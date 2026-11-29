// packages/edu-kernel/src/verifier/stem-verifier.mjs
// xz-stem-verifier：数理化审题与变式题答案确定性验算器（纯递归下降 AST 求值，零 eval 安全风险）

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
 * 校验方程或方程组参考解是否正确且满足定义域
 * @param {{ equations: string[], solution: Record<string, number>, tolerance?: number }} params
 */
export function verifyEquationSolution({ equations, solution, tolerance = 1e-7 }) {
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

  return { valid: allValid, details };
}

/**
 * 检验两个代数式在定义域采样点上是否等价，不等价时返回首个具体反例点供苏格拉底反问启发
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

// SI 国际单位制 7 维量纲向量 [M(kg), L(m), T(s), I(A), Theta(K), N(mol), J(cd)]
export const SI_DIMENSIONS = Object.freeze({
  dimensionless: [0, 0, 0, 0, 0, 0, 0],
  kg: [1, 0, 0, 0, 0, 0, 0],
  m: [0, 1, 0, 0, 0, 0, 0],
  s: [0, 0, 1, 0, 0, 0, 0],
  A: [0, 0, 0, 1, 0, 0, 0],
  velocity: [0, 1, -1, 0, 0, 0, 0],
  acceleration: [0, 1, -2, 0, 0, 0, 0],
  force_N: [1, 1, -2, 0, 0, 0, 0],
  energy_J: [1, 2, -2, 0, 0, 0, 0],
  power_W: [1, 2, -3, 0, 0, 0, 0],
  momentum: [1, 1, -1, 0, 0, 0, 0],
  pressure_Pa: [1, -1, -2, 0, 0, 0, 0],
  charge_C: [0, 0, 1, 1, 0, 0, 0],
  voltage_V: [1, 2, -3, -1, 0, 0, 0],
  resistance_Ohm: [1, 2, -3, -2, 0, 0, 0],
  magnetic_B_T: [1, 0, -2, -1, 0, 0, 0],
});

/**
 * 核验物理公式左右两侧单向乘幂组合量纲是否一致
 * 例如验证 F = B * I * L：lhsTerms=[{unit:"force_N",power:1}], rhsTerms=[{unit:"magnetic_B_T",power:1},{unit:"A",power:1},{unit:"m",power:1}]
 */
export function verifyPhysicalDimension({ lhsTerms, rhsTerms }) {
  const sumVector = (terms) => {
    const vec = [0, 0, 0, 0, 0, 0, 0];
    for (const { unit, power = 1 } of terms) {
      const base = SI_DIMENSIONS[unit];
      if (!base) throw new Error(`E_INVALID_INPUT: 未知物理量单位标识 ${unit}`);
      for (let i = 0; i < 7; i++) vec[i] += base[i] * power;
    }
    return vec;
  };
  const lhsVec = sumVector(lhsTerms);
  const rhsVec = sumVector(rhsTerms);
  const consistent = lhsVec.every((v, i) => Math.abs(v - rhsVec[i]) < 1e-9);
  return { consistent, lhsDimension: lhsVec, rhsDimension: rhsVec };
}
