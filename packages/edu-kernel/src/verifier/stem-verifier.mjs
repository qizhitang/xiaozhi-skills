// packages/edu-kernel/src/verifier/stem-verifier.mjs
// xz-stem-verifier：数理化审题与变式题答案确定性验算器（纯递归下降 AST 求值，零 eval 安全风险，含 44 个 K12 物理量纲库）

const SAFE_FUNCS = Object.freeze({
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  sqrt: (x) => {
    if (x < 0) throw new Error("DOMAIN_ERROR: 负数开平方");
    return Math.sqrt(x);
  },
  abs: Math.abs,
  ln: (x) => {
    if (x <= 0) throw new Error("DOMAIN_ERROR: 对数真数非正");
    return Math.log(x);
  },
  log10: (x) => {
    if (x <= 0) throw new Error("DOMAIN_ERROR: 对数真数非正");
    return Math.log10(x);
  },
  exp: Math.exp,
});

const SAFE_CONSTS = Object.freeze({
  pi: Math.PI,
  PI: Math.PI,
  e: Math.E,
  E: Math.E,
});

function tokenizeMath(expr) {
  const tokens = [];
  let i = 0;
  while (i < expr.length) {
    const ch = expr[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      let num = "";
      while (i < expr.length && /[0-9.]/.test(expr[i])) num += expr[i++];
      tokens.push({ type: "num", value: Number(num) });
      continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      let id = "";
      while (i < expr.length && /[A-Za-z0-9_]/.test(expr[i])) id += expr[i++];
      tokens.push({ type: "id", value: id });
      continue;
    }
    if ("+-*/^()".includes(ch)) {
      tokens.push({ type: "op", value: ch });
      i++;
      continue;
    }
    throw new Error(`UNSAFE_TOKEN: 非法数学表达式字符 '${ch}'`);
  }
  return tokens;
}

export function evalSafeMath(expr, vars = {}) {
  const tokens = tokenizeMath(expr);
  let pos = 0;

  const peek = () => tokens[pos] || null;
  const consume = () => tokens[pos++];

  function parseExpr() {
    let val = parseTerm();
    while (peek()?.type === "op" && (peek().value === "+" || peek().value === "-")) {
      const op = consume().value;
      const rhs = parseTerm();
      val = op === "+" ? val + rhs : val - rhs;
    }
    return val;
  }

  function parseTerm() {
    let val = parsePower();
    while (peek()?.type === "op" && (peek().value === "*" || peek().value === "/")) {
      const op = consume().value;
      const rhs = parsePower();
      if (op === "/") {
        if (Math.abs(rhs) < 1e-12) throw new Error("DOMAIN_ERROR: 分母为零");
        val = val / rhs;
      } else {
        val = val * rhs;
      }
    }
    return val;
  }

  function parsePower() {
    const base = parseUnary();
    if (peek()?.type === "op" && peek().value === "^") {
      consume();
      const exp = parsePower();
      return Math.pow(base, exp);
    }
    return base;
  }

  function parseUnary() {
    if (peek()?.type === "op" && (peek().value === "+" || peek().value === "-")) {
      const op = consume().value;
      const v = parseUnary();
      return op === "-" ? -v : v;
    }
    return parsePrimary();
  }

  function parsePrimary() {
    const tok = peek();
    if (!tok) throw new Error("SYNTAX_ERROR: 表达式意外结束");
    if (tok.type === "num") {
      consume();
      return tok.value;
    }
    if (tok.type === "op" && tok.value === "(") {
      consume();
      const v = parseExpr();
      if (peek()?.value !== ")") throw new Error("SYNTAX_ERROR: 括号未闭合");
      consume();
      return v;
    }
    if (tok.type === "id") {
      consume();
      if (peek()?.value === "(") {
        const fn = SAFE_FUNCS[tok.value];
        if (!fn) throw new Error(`UNSUPPORTED_FUNC: 不支持的函数 ${tok.value}`);
        consume();
        const arg = parseExpr();
        if (peek()?.value !== ")") throw new Error("SYNTAX_ERROR: 函数括号未闭合");
        consume();
        return fn(arg);
      }
      if (Object.hasOwn(vars, tok.value)) return Number(vars[tok.value]);
      if (Object.hasOwn(SAFE_CONSTS, tok.value)) return SAFE_CONSTS[tok.value];
      throw new Error(`UNKNOWN_VAR: 未提供变量值 ${tok.value}`);
    }
    throw new Error(`SYNTAX_ERROR: 无法解析的标记 ${JSON.stringify(tok)}`);
  }

  const result = parseExpr();
  if (pos !== tokens.length) throw new Error("SYNTAX_ERROR: 存在多余尾部表达式");
  if (!Number.isFinite(result)) throw new Error("DOMAIN_ERROR: 计算结果非有限实数");
  return result;
}

/**
 * 校验方程或方程组参考解是否正确、满足定义域，并可选在小整数网格内扫描是否存在未声明的多余整数解
 */
export function verifyEquationSolution({
  equations,
  solution,
  tolerance = 1e-7,
  checkUniqueInGrid = false,
  gridRange = [-10, 10],
}) {
  const details = [];
  let allValid = true;

  for (const eq of equations) {
    const parts = eq.split("=");
    if (parts.length !== 2) {
      throw new Error(`E_INVALID_INPUT: 方程必须包含唯一等号: ${eq}`);
    }
    try {
      const lhs = evalSafeMath(parts[0], solution);
      const rhs = evalSafeMath(parts[1], solution);
      const residual = Math.abs(lhs - rhs);
      const ok = residual <= tolerance;
      if (!ok) allValid = false;
      details.push({ equation: eq, lhs, rhs, residual: Number(residual.toExponential(4)), ok });
    } catch (err) {
      allValid = false;
      details.push({ equation: eq, ok: false, domainError: err.message });
    }
  }

  const extraSolutions = [];
  const varNames = Object.keys(solution || {});
  if (allValid && checkUniqueInGrid && varNames.length === 1) {
    const vName = varNames[0];
    const [lo, hi] = gridRange;
    for (let cand = lo; cand <= hi; cand++) {
      if (Math.abs(cand - solution[vName]) <= tolerance) continue;
      const candSol = { [vName]: cand };
      const hitsAll = equations.every((eq) => {
        const [l, r] = eq.split("=");
        try {
          return Math.abs(evalSafeMath(l, candSol) - evalSafeMath(r, candSol)) <= tolerance;
        } catch {
          return false;
        }
      });
      if (hitsAll) extraSolutions.push(candSol);
    }
  }

  return {
    valid: allValid,
    details,
    ...(checkUniqueInGrid ? { uniqueInGrid: extraSolutions.length === 0, extraSolutions } : {}),
  };
}

/**
 * 检验两个代数式在定义域 12 组有理/无理采样点上是否等价，不等价时返回首个具体反例点供苏格拉底反问启发
 */
export function verifyAlgebraicEquivalence({ exprA, exprB, variables = ["x"], tolerance = 1e-7 }) {
  const sampleGrid = [-3.5, -2, -1.25, -0.5, 0.25, 0.5, 1.3, 2, 2.75, 3.1, 4.2, 5.5];
  let validComparablePoints = 0;

  for (let i = 0; i < sampleGrid.length; i++) {
    const assignment = {};
    for (let vIdx = 0; vIdx < variables.length; vIdx++) {
      assignment[variables[vIdx]] = sampleGrid[(i + vIdx * 3) % sampleGrid.length];
    }
    try {
      const valA = evalSafeMath(exprA, assignment);
      const valB = evalSafeMath(exprB, assignment);
      validComparablePoints++;
      if (Math.abs(valA - valB) > tolerance) {
        return {
          equivalent: false,
          counterExample: {
            assignment,
            valueA: Number(valA.toFixed(6)),
            valueB: Number(valB.toFixed(6)),
          },
        };
      }
    } catch {
      // 跳过分母为零或负数开方点
    }
  }

  if (validComparablePoints < 3) {
    throw new Error("DOMAIN_ERROR: 有效定义域公共采样点不足，请检查根式或分母条件");
  }
  return { equivalent: true, testedPoints: validComparablePoints };
}

// K12 物理全覆盖 44 个常用物理量 SI 国际单位制 7 维量纲向量 [M(kg), L(m), T(s), I(A), Theta(K), N(mol), J(cd)]
export const SI_DIMENSIONS = Object.freeze({
  dimensionless: [0, 0, 0, 0, 0, 0, 0],
  rad: [0, 0, 0, 0, 0, 0, 0],
  kg: [1, 0, 0, 0, 0, 0, 0],
  m: [0, 1, 0, 0, 0, 0, 0],
  s: [0, 0, 1, 0, 0, 0, 0],
  A: [0, 0, 0, 1, 0, 0, 0],
  K: [0, 0, 0, 0, 1, 0, 0],
  mol: [0, 0, 0, 0, 0, 1, 0],
  cd: [0, 0, 0, 0, 0, 0, 1],
  area_m2: [0, 2, 0, 0, 0, 0, 0],
  volume_m3: [0, 3, 0, 0, 0, 0, 0],
  frequency_Hz: [0, 0, -1, 0, 0, 0, 0],
  period_s: [0, 0, 1, 0, 0, 0, 0],
  velocity: [0, 1, -1, 0, 0, 0, 0],
  acceleration: [0, 1, -2, 0, 0, 0, 0],
  angular_velocity: [0, 0, -1, 0, 0, 0, 0],
  angular_acceleration: [0, 0, -2, 0, 0, 0, 0],
  density: [1, -3, 0, 0, 0, 0, 0],
  force_N: [1, 1, -2, 0, 0, 0, 0],
  spring_k: [1, 0, -2, 0, 0, 0, 0],
  surface_tension: [1, 0, -2, 0, 0, 0, 0],
  pressure_Pa: [1, -1, -2, 0, 0, 0, 0],
  energy_J: [1, 2, -2, 0, 0, 0, 0],
  torque_Nm: [1, 2, -2, 0, 0, 0, 0],
  power_W: [1, 2, -3, 0, 0, 0, 0],
  momentum: [1, 1, -1, 0, 0, 0, 0],
  impulse_Ns: [1, 1, -1, 0, 0, 0, 0],
  gravitational_G: [-1, 3, -2, 0, 0, 0, 0],
  specific_heat_c: [0, 2, -2, 0, -1, 0, 0],
  latent_heat_L: [0, 2, -2, 0, 0, 0, 0],
  molar_mass: [1, 0, 0, 0, 0, -1, 0],
  gas_const_R: [1, 2, -2, 0, -1, -1, 0],
  charge_C: [0, 0, 1, 1, 0, 0, 0],
  voltage_V: [1, 2, -3, -1, 0, 0, 0],
  electric_field_E: [1, 1, -3, -1, 0, 0, 0],
  capacitance_F: [-1, -2, 4, 2, 0, 0, 0],
  resistance_Ohm: [1, 2, -3, -2, 0, 0, 0],
  resistivity_Ohm_m: [1, 3, -3, -2, 0, 0, 0],
  conductivity_S_m: [-1, -3, 3, 2, 0, 0, 0],
  magnetic_B_T: [1, 0, -2, -1, 0, 0, 0],
  magnetic_flux_Wb: [1, 2, -2, -1, 0, 0, 0],
  inductance_H: [1, 2, -2, -2, 0, 0, 0],
  coulomb_k: [1, 3, -4, -2, 0, 0, 0],
  planck_h: [1, 2, -1, 0, 0, 0, 0],
});

function sumTermVector(terms) {
  const vec = [0, 0, 0, 0, 0, 0, 0];
  for (const { unit, power = 1 } of terms) {
    const base = SI_DIMENSIONS[unit];
    if (!base) throw new Error(`E_INVALID_INPUT: 未知物理量单位标识 ${unit}`);
    for (let i = 0; i < 7; i++) vec[i] += base[i] * power;
  }
  return vec;
}

/**
 * 核验物理公式等号两侧及可选加减多项式的量纲同质性
 * 支持：lhsTerms vs rhsTerms，或 additiveGroups: [terms1, terms2, ...]（检验加减项必须同量纲）
 */
export function verifyPhysicalDimension({ lhsTerms, rhsTerms, additiveGroups = [] }) {
  const lhsVec = sumTermVector(lhsTerms);
  const rhsVec = sumTermVector(rhsTerms);
  let consistent = lhsVec.every((v, i) => Math.abs(v - rhsVec[i]) < 1e-9);
  const groupVectors = additiveGroups.map(sumTermVector);
  for (const gv of groupVectors) {
    if (!lhsVec.every((v, i) => Math.abs(v - gv[i]) < 1e-9)) {
      consistent = false;
    }
  }
  return {
    consistent,
    lhsDimension: lhsVec,
    rhsDimension: rhsVec,
    ...(groupVectors.length ? { additiveGroupDimensions: groupVectors } : {}),
  };
}
