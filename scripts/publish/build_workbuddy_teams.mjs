#!/usr/bin/env node
// scripts/publish/build_workbuddy_teams.mjs
// 构建并严格校验符合 WorkBuddy 开放平台《专家团开发规范》(https://open.workbuddy.cn/docs/expert-team) 的
// 5 支免费关键节点与素养标杆专家团插件（expertType: "team"，全员采用团队专属原创协作工作流技能，零原样照搬开源仓原子技能目录）：
//   1. exam-loss-diagnosis-team   -> 「初高中期中期末多科失分会诊团」（1 主理人 + 3 成员：文理并行诊脉 + 时间负荷制衡 + HTML五维雷达报告）
//   2. junior-senior-bridge-team  -> 「初三升高一八科衔接选科专家团」（1 主理人 + 3 成员：高一必修一断层扫描 + 新高考选科推演 + 四周预习路线图）
//   3. stem-exam-audit-team       -> 「初高中试卷命题与独立审题专家团」（1 主理人 + 3 成员：细目表梯度命题 + 独立盲解挑刺唯一解与超纲 + 讲评量规）
//   4. english-four-skills-team   -> 「初高中英语读写听说四维专家团」（1 主理人 + 3 成员：语篇干扰项破译 + 读后续写与句法诊断 + 词汇听说排期）
//   5. interdisciplinary-pbl-team -> 「中小学跨学科项目探究专家团」（1 主理人 + 3 成员：理科实证建模 + 人文史地视角 + 费曼答辩与康奈尔结题）
//
// 核心工程与合规保障：
//   - 严守专家团 plugin.json 规范：expertType="team", profession 与 displayName 完全一致且 <= 15 字，displayDescription.zh 严控 40-50 字
//   - 根目录生成 settings.json 显式绑定带团队前缀的主理人 Agent（禁止通用 team-lead 命名），Agent frontmatter 零 tools 越权字段
//   - 主理人强制执行 TeamCreate 正式多智能体并行/阶段编排铁律 + 单题快速分流兜底 + 自包含交互式 HTML 诊断看板落盘规范
//   - 25 张（5 张团队多节点徽章图 + 20 张成员角色肖像器物图）512x512 非文字插画 PNG，强制与 34 款单专家跨库 SHA-256 零碰撞（公约 2.2.2）
//   - 原创团队协同工作流技能 + 学段边界专卷隔离（公约 2.6.2）+ 包内相对路径 100% 完整性校验 + 市场拒审词与观察词门禁

import { createHash } from "node:crypto";
import { deflateSync } from "node:zlib";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { findPython } from "../lib/python.mjs";
import { scan as scanReviewRisk } from "../check-review-risk.mjs";
import { countChineseChars } from "./build_workbuddy_experts.mjs";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const COMMON_AUTHOR = {
  name: "小智伴学",
  email: "opensource@xiaozhi.study",
};

// ==================== 纯 Node 零依赖 512x512 专家团徽章与成员角色插画渲染器 ====================

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type, "ascii");
  const body = Buffer.concat([t, data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}

function encodeRgbaPng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const compressed = deflateSync(raw, { level: 6 });
  return Buffer.concat([signature, pngChunk("IHDR", ihdr), pngChunk("IDAT", compressed), pngChunk("IEND", Buffer.alloc(0))]);
}

function blendPixel(buf, w, h, x, y, r, g, b, a = 255) {
  if (x < 0 || x >= w || y < 0 || y >= h || a <= 0) return;
  const idx = (y * w + x) * 4;
  if (a >= 255) {
    buf[idx] = r;
    buf[idx + 1] = g;
    buf[idx + 2] = b;
    buf[idx + 3] = 255;
    return;
  }
  const alpha = a / 255;
  const inv = 1 - alpha;
  buf[idx] = Math.round(r * alpha + buf[idx] * inv);
  buf[idx + 1] = Math.round(g * alpha + buf[idx + 1] * inv);
  buf[idx + 2] = Math.round(b * alpha + buf[idx + 2] * inv);
  buf[idx + 3] = 255;
}

function fillRoundedRect(buf, w, h, x0, y0, rw, rh, radius, [r, g, b, a = 255]) {
  const x1 = x0 + rw;
  const y1 = y0 + rh;
  for (let y = Math.max(0, Math.floor(y0)); y < Math.min(h, Math.ceil(y1)); y++) {
    for (let x = Math.max(0, Math.floor(x0)); x < Math.min(w, Math.ceil(x1)); x++) {
      const cx = x < x0 + radius ? x0 + radius : x > x1 - radius ? x1 - radius : x;
      const cy = y < y0 + radius ? y0 + radius : y > y1 - radius ? y1 - radius : y;
      const dist = Math.hypot(x - cx, y - cy);
      if (dist <= radius + 0.5) {
        const cov = dist <= radius - 0.5 ? 1 : Math.max(0, radius + 0.5 - dist);
        blendPixel(buf, w, h, x, y, r, g, b, Math.round(a * cov));
      }
    }
  }
}

function fillCircle(buf, w, h, cx, cy, radius, [r, g, b, a = 255]) {
  for (let y = Math.max(0, Math.floor(cy - radius - 1)); y <= Math.min(h - 1, Math.ceil(cy + radius + 1)); y++) {
    for (let x = Math.max(0, Math.floor(cx - radius - 1)); x <= Math.min(w - 1, Math.ceil(cx + radius + 1)); x++) {
      const dist = Math.hypot(x - cx, y - cy);
      if (dist <= radius + 0.5) {
        const cov = dist <= radius - 0.5 ? 1 : Math.max(0, radius + 0.5 - dist);
        blendPixel(buf, w, h, x, y, r, g, b, Math.round(a * cov));
      }
    }
  }
}

function drawRing(buf, w, h, cx, cy, outerR, thickness, [r, g, b, a = 255]) {
  const innerR = Math.max(0, outerR - thickness);
  for (let y = Math.max(0, Math.floor(cy - outerR - 1)); y <= Math.min(h - 1, Math.ceil(cy + outerR + 1)); y++) {
    for (let x = Math.max(0, Math.floor(cx - outerR - 1)); x <= Math.min(w - 1, Math.ceil(cx + outerR + 1)); x++) {
      const dist = Math.hypot(x - cx, y - cy);
      if (dist <= outerR + 0.5 && dist >= innerR - 0.5) {
        const covOut = dist <= outerR - 0.5 ? 1 : Math.max(0, outerR + 0.5 - dist);
        const covIn = dist >= innerR + 0.5 ? 1 : Math.max(0, dist - (innerR - 0.5));
        blendPixel(buf, w, h, x, y, r, g, b, Math.round(a * Math.min(covOut, covIn)));
      }
    }
  }
}

function drawLine(buf, w, h, x0, y0, x1, y1, thickness, color) {
  const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 1.5));
  const rad = thickness / 2;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    fillCircle(buf, w, h, x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, rad, color);
  }
}

function fillTriangle(buf, w, h, p1, p2, p3, [r, g, b, a = 255]) {
  const minX = Math.max(0, Math.floor(Math.min(p1[0], p2[0], p3[0])));
  const maxX = Math.min(w - 1, Math.ceil(Math.max(p1[0], p2[0], p3[0])));
  const minY = Math.max(0, Math.floor(Math.min(p1[1], p2[1], p3[1])));
  const maxY = Math.min(h - 1, Math.ceil(Math.max(p1[1], p2[1], p3[1])));
  const edge = (aPt, bPt, cPt) => (cPt[0] - aPt[0]) * (bPt[1] - aPt[1]) - (cPt[1] - aPt[1]) * (bPt[0] - aPt[0]);
  const area = edge(p1, p2, p3);
  if (area === 0) return;
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const pt = [x + 0.5, y + 0.5];
      const w0 = edge(p2, p3, pt) / area;
      const w1 = edge(p3, p1, pt) / area;
      const w2 = edge(p1, p2, pt) / area;
      if (w0 >= 0 && w1 >= 0 && w2 >= 0) blendPixel(buf, w, h, x, y, r, g, b, a);
    }
  }
}

const TEAM_AVATAR_CONFIGS = {
  "team-exam-loss": {
    bgTop: [17, 24, 68],
    bgBot: [30, 88, 138],
    accent: [56, 189, 248],
    gold: [251, 191, 36],
    emblem: "radar_roundtable",
  },
  "team-g9-g10-bridge": {
    bgTop: [24, 52, 86],
    bgBot: [15, 118, 110],
    accent: [52, 211, 153],
    gold: [245, 158, 11],
    emblem: "arch_bridge_constellation",
  },
  "team-stem-audit": {
    bgTop: [22, 64, 58],
    bgBot: [38, 86, 108],
    accent: [251, 146, 60],
    gold: [253, 224, 71],
    emblem: "blueprint_blind_audit",
  },
  "team-english-4d": {
    bgTop: [30, 41, 114],
    bgBot: [14, 116, 144],
    accent: [251, 113, 133],
    gold: [250, 204, 21],
    emblem: "quad_discourse_wave",
  },
  "team-interdisciplinary-pbl": {
    bgTop: [19, 78, 74],
    bgBot: [30, 64, 118],
    accent: [251, 191, 36],
    gold: [56, 189, 248],
    emblem: "pbl_hex_prism",
  },
};

const MEMBER_AVATAR_CONFIGS = {
  // 1. 期中期末多科失分会诊团 (1 lead + 3 members)
  "exam-loss-lead": { bgTop: [30, 58, 138], bgBot: [23, 37, 84], coat: [248, 250, 252], accent: [251, 191, 36], headware: "glasses", prop: "conductor_radar" },
  "exam-loss-stem": { bgTop: [14, 116, 144], bgBot: [21, 94, 117], coat: [224, 242, 254], accent: [56, 189, 248], headware: "goggles", prop: "compass_circuit" },
  "exam-loss-hum": { bgTop: [124, 45, 18], bgBot: [154, 52, 18], coat: [254, 243, 199], accent: [251, 146, 60], headware: "beret", prop: "scroll_quill" },
  "exam-loss-roi": { bgTop: [6, 95, 70], bgBot: [4, 120, 87], coat: [236, 253, 245], accent: [52, 211, 153], headware: "headset", prop: "clock_moon_scale" },

  // 2. 初三升高一八科衔接选科专家团 (1 lead + 3 members)
  "bridge-lead": { bgTop: [49, 46, 129], bgBot: [30, 27, 75], coat: [238, 242, 255], accent: [250, 204, 21], headware: "cap", prop: "bridge_compass" },
  "bridge-stem": { bgTop: [3, 105, 161], bgBot: [12, 74, 110], coat: [240, 249, 255], accent: [125, 211, 252], headware: "glasses", prop: "vector_parabola" },
  "bridge-literacy": { bgTop: [131, 24, 67], bgBot: [157, 23, 77], coat: [253, 242, 248], accent: [244, 114, 182], headware: "beret", prop: "dual_books_chain" },
  "bridge-elective": { bgTop: [17, 94, 89], bgBot: [19, 78, 74], coat: [240, 253, 250], accent: [45, 212, 191], headware: "headset", prop: "elective_tree" },

  // 3. 初高中试卷命题与独立审题专家团 (1 lead + 3 members)
  "audit-lead": { bgTop: [20, 83, 45], bgBot: [22, 101, 52], coat: [240, 253, 244], accent: [251, 191, 36], headware: "glasses", prop: "gavel_blueprint" },
  "audit-setter": { bgTop: [30, 64, 175], bgBot: [29, 78, 216], coat: [239, 246, 255], accent: [96, 165, 250], headware: "cap", prop: "matrix_grid" },
  "audit-challenger": { bgTop: [127, 29, 29], bgBot: [153, 27, 27], coat: [254, 242, 242], accent: [248, 113, 113], headware: "goggles", prop: "magnifier_shield" },
  "audit-rubric": { bgTop: [91, 33, 182], bgBot: [109, 40, 217], coat: [245, 243, 255], accent: [192, 132, 252], headware: "beret", prop: "tiered_rubric" },

  // 4. 初高中英语读写听说四维专家团 (1 lead + 3 members)
  "eng4d-lead": { bgTop: [30, 58, 138], bgBot: [14, 116, 144], coat: [240, 249, 255], accent: [251, 113, 133], headware: "glasses", prop: "quad_compass" },
  "eng4d-discourse": { bgTop: [13, 148, 136], bgBot: [17, 94, 89], coat: [240, 253, 250], accent: [250, 204, 21], headware: "goggles", prop: "chain_lens" },
  "eng4d-writing": { bgTop: [159, 18, 57], bgBot: [131, 24, 67], coat: [255, 241, 242], accent: [253, 186, 116], headware: "beret", prop: "fountain_arc" },
  "eng4d-audio": { bgTop: [67, 56, 202], bgBot: [49, 46, 129], coat: [238, 242, 255], accent: [56, 189, 248], headware: "headset", prop: "sound_bars" },

  // 5. 中小学跨学科项目探究专家团 (1 lead + 3 members)
  "pbl-lead": { bgTop: [15, 118, 110], bgBot: [30, 58, 138], coat: [240, 253, 250], accent: [251, 191, 36], headware: "cap", prop: "hex_prism" },
  "pbl-stem": { bgTop: [2, 132, 199], bgBot: [12, 74, 110], coat: [240, 249, 255], accent: [52, 211, 153], headware: "goggles", prop: "flask_axes" },
  "pbl-hum": { bgTop: [146, 64, 14], bgBot: [120, 53, 15], coat: [255, 251, 235], accent: [244, 114, 182], headware: "beret", prop: "atlas_card" },
  "pbl-judge": { bgTop: [88, 28, 135], bgBot: [59, 7, 100], coat: [250, 245, 255], accent: [250, 204, 21], headware: "glasses", prop: "feynman_stage" },
};

export function renderTeamBadgeAvatarPng(themeKey) {
  const cfg = TEAM_AVATAR_CONFIGS[themeKey];
  if (!cfg) throw new Error(`未知专家团主题: ${themeKey}`);
  const W = 512;
  const H = 512;
  const buf = Buffer.alloc(W * H * 4);

  for (let y = 0; y < H; y++) {
    const ty = y / H;
    for (let x = 0; x < W; x++) {
      const tx = x / W;
      const t = 0.65 * ty + 0.35 * tx;
      const idx = (y * W + x) * 4;
      buf[idx] = Math.round(cfg.bgTop[0] * (1 - t) + cfg.bgBot[0] * t);
      buf[idx + 1] = Math.round(cfg.bgTop[1] * (1 - t) + cfg.bgBot[1] * t);
      buf[idx + 2] = Math.round(cfg.bgTop[2] * (1 - t) + cfg.bgBot[2] * t);
      buf[idx + 3] = 255;
    }
  }

  fillRoundedRect(buf, W, H, 40, 40, 432, 432, 56, [255, 255, 255, 22]);
  drawRing(buf, W, H, 256, 256, 188, 7, [...cfg.accent, 150]);
  drawRing(buf, W, H, 256, 256, 136, 4, [...cfg.gold, 130]);

  const nodes = [
    [256, 98],
    [112, 340],
    [400, 340],
  ];
  for (const [nx, ny] of nodes) {
    drawLine(buf, W, H, 256, 256, nx, ny, 8, [...cfg.accent, 210]);
  }
  for (let i = 0; i < nodes.length; i++) {
    const [ax, ay] = nodes[i];
    const [bx, by] = nodes[(i + 1) % nodes.length];
    drawLine(buf, W, H, ax, ay, bx, by, 5, [255, 255, 255, 110]);
  }

  if (cfg.emblem === "radar_roundtable") {
    const radarPts = [
      [256, 166],
      [338, 226],
      [308, 322],
      [204, 322],
      [174, 226],
    ];
    for (let i = 0; i < radarPts.length; i++) {
      const pA = radarPts[i];
      const pB = radarPts[(i + 1) % radarPts.length];
      fillTriangle(buf, W, H, [256, 256], pA, pB, [...cfg.accent, 95]);
      drawLine(buf, W, H, pA[0], pA[1], pB[0], pB[1], 6, [...cfg.gold, 245]);
    }
    fillCircle(buf, W, H, 256, 256, 36, [...cfg.gold, 255]);
    fillCircle(buf, W, H, 256, 256, 16, [17, 24, 68, 255]);
  } else if (cfg.emblem === "arch_bridge_constellation") {
    fillRoundedRect(buf, W, H, 154, 198, 24, 128, 8, [...cfg.gold, 255]);
    fillRoundedRect(buf, W, H, 334, 198, 24, 128, 8, [...cfg.accent, 255]);
    fillRoundedRect(buf, W, H, 124, 276, 264, 20, 10, [248, 250, 252, 245]);
    drawLine(buf, W, H, 166, 206, 256, 276, 7, [...cfg.gold, 230]);
    drawLine(buf, W, H, 346, 206, 256, 276, 7, [...cfg.accent, 230]);
    fillCircle(buf, W, H, 256, 214, 28, [255, 255, 255, 245]);
    fillTriangle(buf, W, H, [256, 194], [238, 226], [274, 226], [15, 118, 110, 255]);
  } else if (cfg.emblem === "blueprint_blind_audit") {
    fillRoundedRect(buf, W, H, 174, 166, 152, 184, 18, [248, 250, 252, 248]);
    for (let r = 0; r < 4; r++) {
      fillRoundedRect(buf, W, H, 196, 194 + r * 34, 108 - (r % 2) * 24, 12, 6, [30, 64, 175, 200]);
    }
    drawRing(buf, W, H, 314, 294, 46, 12, [239, 68, 68, 255]);
    fillCircle(buf, W, H, 314, 294, 34, [254, 226, 226, 210]);
    drawLine(buf, W, H, 346, 326, 386, 366, 18, [239, 68, 68, 255]);
  } else if (cfg.emblem === "quad_discourse_wave") {
    // 四象限读写听说菱形环 + 中央声波频谱柱
    fillCircle(buf, W, H, 256, 256, 86, [248, 250, 252, 245]);
    const bars = [
      [204, 232, 16, 48],
      [228, 208, 16, 96],
      [252, 192, 16, 128],
      [276, 214, 16, 84],
      [300, 236, 16, 40],
    ];
    for (let i = 0; i < bars.length; i++) {
      const [bx, by, bw, bh] = bars[i];
      fillRoundedRect(buf, W, H, bx, by, bw, bh, 8, i % 2 === 0 ? [...cfg.accent, 255] : [14, 116, 144, 255]);
    }
    drawRing(buf, W, H, 256, 256, 92, 7, [...cfg.gold, 255]);
  } else if (cfg.emblem === "pbl_hex_prism") {
    // 跨学科六角棱镜三原色叠加徽标
    fillCircle(buf, W, H, 226, 234, 54, [56, 189, 248, 190]);
    fillCircle(buf, W, H, 286, 234, 54, [251, 191, 36, 190]);
    fillCircle(buf, W, H, 256, 286, 54, [52, 211, 153, 190]);
    fillCircle(buf, W, H, 256, 254, 26, [255, 255, 255, 250]);
    fillTriangle(buf, W, H, [256, 236], [240, 266], [272, 266], [19, 78, 74, 255]);
  }

  for (let i = 0; i < nodes.length; i++) {
    const [nx, ny] = nodes[i];
    fillCircle(buf, W, H, nx, ny, 34, i === 0 ? [...cfg.gold, 255] : [248, 250, 252, 255]);
    fillCircle(buf, W, H, nx, ny, 18, i === 0 ? [30, 41, 59, 255] : [...cfg.accent, 255]);
  }

  return encodeRgbaPng(W, H, buf);
}

export function renderMemberCharacterAvatarPng(memberKey) {
  const cfg = MEMBER_AVATAR_CONFIGS[memberKey];
  if (!cfg) throw new Error(`未知专家团成员头像配置: ${memberKey}`);
  const W = 512;
  const H = 512;
  const buf = Buffer.alloc(W * H * 4);

  for (let y = 0; y < H; y++) {
    const t = y / H;
    const r = Math.round(cfg.bgTop[0] * (1 - t) + cfg.bgBot[0] * t);
    const g = Math.round(cfg.bgTop[1] * (1 - t) + cfg.bgBot[1] * t);
    const b = Math.round(cfg.bgTop[2] * (1 - t) + cfg.bgBot[2] * t);
    for (let x = 0; x < W; x++) {
      const idx = (y * W + x) * 4;
      buf[idx] = r;
      buf[idx + 1] = g;
      buf[idx + 2] = b;
      buf[idx + 3] = 255;
    }
  }

  fillCircle(buf, W, H, 232, 226, 164, [255, 255, 255, 24]);
  drawRing(buf, W, H, 232, 226, 184, 5, [...cfg.accent, 130]);

  fillRoundedRect(buf, W, H, 108, 304, 248, 156, 68, [...cfg.coat, 255]);
  fillTriangle(buf, W, H, [202, 304], [262, 304], [232, 368], [...cfg.accent, 255]);
  fillCircle(buf, W, H, 232, 198, 76, [254, 226, 198, 255]);
  fillRoundedRect(buf, W, H, 154, 114, 156, 54, 26, [30, 41, 59, 255]);
  fillCircle(buf, W, H, 206, 196, 8, [15, 23, 42, 255]);
  fillCircle(buf, W, H, 258, 196, 8, [15, 23, 42, 255]);
  fillRoundedRect(buf, W, H, 214, 228, 36, 10, 5, [217, 119, 6, 220]);

  if (cfg.headware === "glasses") {
    drawRing(buf, W, H, 206, 196, 22, 5, [...cfg.accent, 255]);
    drawRing(buf, W, H, 258, 196, 22, 5, [...cfg.accent, 255]);
    drawLine(buf, W, H, 228, 196, 236, 196, 5, [...cfg.accent, 255]);
  } else if (cfg.headware === "goggles") {
    fillRoundedRect(buf, W, H, 172, 132, 120, 28, 12, [...cfg.accent, 245]);
    fillCircle(buf, W, H, 204, 146, 10, [255, 255, 255, 240]);
    fillCircle(buf, W, H, 260, 146, 10, [255, 255, 255, 240]);
  } else if (cfg.headware === "beret") {
    fillRoundedRect(buf, W, H, 148, 102, 168, 42, 20, [...cfg.accent, 255]);
    fillCircle(buf, W, H, 232, 96, 12, [255, 255, 255, 240]);
  } else if (cfg.headware === "headset") {
    drawRing(buf, W, H, 232, 192, 86, 8, [...cfg.accent, 245]);
    fillRoundedRect(buf, W, H, 134, 176, 24, 48, 10, [...cfg.accent, 255]);
    fillRoundedRect(buf, W, H, 306, 176, 24, 48, 10, [...cfg.accent, 255]);
  } else if (cfg.headware === "cap") {
    fillTriangle(buf, W, H, [232, 84], [140, 130], [324, 130], [...cfg.accent, 255]);
    fillRoundedRect(buf, W, H, 176, 126, 112, 20, 8, [15, 23, 42, 255]);
  }

  fillCircle(buf, W, H, 384, 368, 82, [15, 23, 42, 235]);
  drawRing(buf, W, H, 384, 368, 82, 6, [...cfg.accent, 255]);

  switch (cfg.prop) {
    case "conductor_radar":
      drawRing(buf, W, H, 384, 368, 46, 5, [251, 191, 36, 245]);
      drawLine(buf, W, H, 352, 400, 420, 332, 8, [255, 255, 255, 255]);
      fillCircle(buf, W, H, 420, 332, 12, [56, 189, 248, 255]);
      break;
    case "compass_circuit":
      fillTriangle(buf, W, H, [384, 318], [348, 408], [364, 408], [56, 189, 248, 255]);
      fillTriangle(buf, W, H, [384, 318], [420, 408], [404, 408], [125, 211, 252, 255]);
      fillCircle(buf, W, H, 384, 318, 11, [251, 191, 36, 255]);
      break;
    case "scroll_quill":
      fillRoundedRect(buf, W, H, 344, 338, 64, 64, 12, [254, 243, 199, 255]);
      drawLine(buf, W, H, 364, 396, 422, 326, 10, [251, 146, 60, 255]);
      break;
    case "clock_moon_scale":
      drawRing(buf, W, H, 384, 368, 44, 7, [52, 211, 153, 255]);
      drawLine(buf, W, H, 384, 368, 384, 338, 7, [255, 255, 255, 255]);
      drawLine(buf, W, H, 384, 368, 410, 380, 7, [251, 191, 36, 255]);
      break;
    case "bridge_compass":
      fillRoundedRect(buf, W, H, 340, 376, 88, 16, 8, [250, 204, 21, 255]);
      fillTriangle(buf, W, H, [384, 322], [352, 376], [416, 376], [129, 140, 248, 245]);
      break;
    case "vector_parabola":
      drawLine(buf, W, H, 342, 396, 426, 396, 5, [255, 255, 255, 210]);
      drawLine(buf, W, H, 354, 412, 354, 324, 5, [255, 255, 255, 210]);
      drawLine(buf, W, H, 354, 396, 418, 334, 9, [56, 189, 248, 255]);
      fillCircle(buf, W, H, 418, 334, 11, [250, 204, 21, 255]);
      break;
    case "dual_books_chain":
      fillRoundedRect(buf, W, H, 342, 344, 38, 52, 8, [244, 114, 182, 255]);
      fillRoundedRect(buf, W, H, 388, 344, 38, 52, 8, [253, 224, 71, 255]);
      drawRing(buf, W, H, 384, 370, 14, 5, [255, 255, 255, 255]);
      break;
    case "elective_tree":
      drawLine(buf, W, H, 384, 408, 384, 356, 8, [255, 255, 255, 255]);
      drawLine(buf, W, H, 384, 364, 352, 336, 7, [45, 212, 191, 255]);
      drawLine(buf, W, H, 384, 364, 416, 336, 7, [251, 191, 36, 255]);
      fillCircle(buf, W, H, 352, 336, 12, [45, 212, 191, 255]);
      fillCircle(buf, W, H, 416, 336, 12, [251, 191, 36, 255]);
      break;
    case "gavel_blueprint":
      fillRoundedRect(buf, W, H, 352, 332, 64, 26, 8, [251, 191, 36, 255]);
      drawLine(buf, W, H, 384, 358, 384, 410, 10, [255, 255, 255, 255]);
      break;
    case "matrix_grid":
      for (let r = 0; r < 2; r++) {
        for (let c = 0; c < 2; c++) {
          fillRoundedRect(buf, W, H, 348 + c * 40, 332 + r * 40, 32, 32, 7, r === c ? [96, 165, 250, 255] : [255, 255, 255, 235]);
        }
      }
      break;
    case "magnifier_shield":
      drawRing(buf, W, H, 376, 360, 32, 8, [248, 113, 113, 255]);
      drawLine(buf, W, H, 398, 382, 424, 408, 11, [255, 255, 255, 255]);
      break;
    case "quad_compass":
      drawRing(buf, W, H, 384, 368, 44, 6, [251, 113, 133, 255]);
      drawLine(buf, W, H, 384, 326, 384, 410, 6, [255, 255, 255, 230]);
      drawLine(buf, W, H, 342, 368, 426, 368, 6, [250, 204, 21, 245]);
      break;
    case "chain_lens":
      drawRing(buf, W, H, 366, 368, 24, 6, [250, 204, 21, 255]);
      drawRing(buf, W, H, 402, 368, 24, 6, [45, 212, 191, 255]);
      break;
    case "fountain_arc":
      fillTriangle(buf, W, H, [384, 320], [358, 392], [410, 392], [253, 186, 116, 255]);
      fillCircle(buf, W, H, 384, 370, 10, [15, 23, 42, 255]);
      break;
    case "sound_bars":
      fillRoundedRect(buf, W, H, 348, 364, 14, 34, 6, [56, 189, 248, 255]);
      fillRoundedRect(buf, W, H, 370, 340, 14, 58, 6, [250, 204, 21, 255]);
      fillRoundedRect(buf, W, H, 392, 352, 14, 46, 6, [56, 189, 248, 255]);
      fillRoundedRect(buf, W, H, 414, 372, 14, 26, 6, [244, 114, 182, 255]);
      break;
    case "hex_prism":
      fillTriangle(buf, W, H, [384, 322], [344, 398], [424, 398], [251, 191, 36, 240]);
      fillTriangle(buf, W, H, [384, 410], [344, 338], [424, 338], [56, 189, 248, 175]);
      break;
    case "flask_axes":
      fillTriangle(buf, W, H, [384, 332], [348, 404], [420, 404], [52, 211, 153, 255]);
      fillRoundedRect(buf, W, H, 372, 320, 24, 24, 6, [240, 249, 255, 255]);
      break;
    case "atlas_card":
      fillRoundedRect(buf, W, H, 344, 338, 80, 60, 10, [255, 251, 235, 255]);
      fillCircle(buf, W, H, 384, 368, 20, [244, 114, 182, 255]);
      break;
    case "feynman_stage":
      fillRoundedRect(buf, W, H, 344, 334, 80, 52, 10, [250, 204, 21, 255]);
      drawLine(buf, W, H, 384, 386, 384, 412, 9, [255, 255, 255, 255]);
      drawLine(buf, W, H, 356, 412, 412, 412, 8, [255, 255, 255, 255]);
      break;
    default:
      fillRoundedRect(buf, W, H, 346, 384, 76, 18, 6, [192, 132, 252, 255]);
      fillRoundedRect(buf, W, H, 356, 358, 56, 18, 6, [250, 204, 21, 255]);
      fillRoundedRect(buf, W, H, 366, 332, 36, 18, 6, [52, 211, 153, 255]);
      break;
  }

  return encodeRgbaPng(W, H, buf);
}

// ==================== 学段物理裁剪工具与正则校验常量 ====================

const HS_LATE_REF_RE = /(^|-)(hs2|hs3)(-|\.md$)|-elective\.md$/i;
const PRIMARY_UPPER_REF_RE = /^primary-upper-/i;
const DEV_SKIP_EXT = /\.(js|mjs|cjs|py|bak)$/i;
const INTERNAL_REF_RE =
  /(?<![A-Za-z0-9_/-])((?:\.\/)?(?:shared|references|schemas|skills|subskills|avatars|agents)\/[A-Za-z0-9_./-]+\.(?:md|json|png|svg|ya?ml))/g;

export function shouldPruneTeamReferenceFile(stageMode, fileName) {
  if (stageMode === "secondary") {
    return PRIMARY_UPPER_REF_RE.test(fileName);
  }
  if (stageMode === "bridge_g9_g10") {
    return HS_LATE_REF_RE.test(fileName) || PRIMARY_UPPER_REF_RE.test(fileName);
  }
  return false;
}

// ==================== 5 支免费专家团产品规格定义（原生多角色协同工作流技能） ====================

export const FREE_TEAM_SPECS = [
  {
    name: "exam-loss-diagnosis-team",
    version: "3.0.8",
    stageMode: "secondary",
    teamAvatarTheme: "team-exam-loss",
    description: "4-role secondary school midterm/final multi-subject exam loss diagnosis team delivering cross-subject root-cause linkage, time-budget arbitration, and HTML radar schedules",
    // displayName.zh === profession.zh (14 字 <= 15 字上限)
    displayName: {
      zh: "初高中期中期末多科失分会诊团",
      en: "Secondary Midterm & Final Exam MDT Diagnosis Team",
    },
    profession: {
      zh: "初高中期中期末多科失分会诊团",
      en: "Secondary Midterm & Final Exam MDT Diagnosis Team",
    },
    // 纯汉字 45 字，总字数 46 字 -> 严格落在 40-50 字硬性区间
    displayDescription: {
      zh: "四位学科与规划专家分三阶段会诊期中期末多科卷面，文理并行拆解错因与跨科断层并直出两周抢分课表",
      en: "4 specialists collaborate across 3 phases to diagnose multi-subject midterm/final exam errors, cross-subject gaps, and output a 14-day HTML action dashboard.",
    },
    tags: [
      { zh: "期中期末会诊", en: "Exam MDT Diagnosis" },
      { zh: "多科错因复盘", en: "Multi-Subject Audit" },
      { zh: "抢分时间排期", en: "Time ROI Schedule" },
    ],
    quickPrompts: [
      {
        zh: "刚考完期中考试，语数英物化多科都有不该丢的分，请专家团联合会诊先救哪科并生成两周复盘课表",
        en: "Midterm scores are out with avoidable losses across Math, Physics, Chemistry, Chinese, and English. Run a team diagnosis and build a 14-day recovery plan.",
      },
      {
        zh: "孩子初二物理和数学成绩同时下滑，每天自主时间只有90分钟，请会诊跨科病根并分配各科黄金时间",
        en: "Grade 8 Physics and Math dropped together with only 90 min of daily self-study time. Diagnose cross-subject root causes and allocate daily study budgets.",
      },
      {
        zh: "高一月考六科错题堆成山来不及全部重做，请专家团按投入产出比裁决保留哪些核心动作并导出可视化报告",
        en: "Grade 10 monthly exam left too many errors across 6 subjects. Arbitrate high-ROI recovery actions and export an HTML diagnostic dashboard.",
      },
    ],
    workflowSkills: [
      {
        id: "mdt-stem-diagnostics",
        description: "Multi-subject STEM root-cause attribution and cross-subject prerequisite linkage workflow for secondary midterm and final exam diagnosis",
        body: `# 理科多科失分联诊与跨科前置断层工作流

本规程专为「初高中期中期末多科失分会诊团」Phase 1 理科会诊官设计，聚焦数学、物理、化学、生物及初中综合科学的考后联合归因。

## 一、 证据先行与四维错因归类
1. 核对学生已提交的学科、年级、失分题型与实际作答步骤；若仅提供分数未给原题过程，**只列待核实假设并标明需补充的卷面证据，绝不瞎猜贴编码**。
2. 对有过程证据的失分题，按 \`shared/vocab.md\` 归入四维根因：**概念边界混淆 / 运算代数变形失误 / 读题漏条件与单位 / 模型与方法选错**。

## 二、 跨科前置工具链排查表（核心差异化）
- **物理 → 数学工具断层**：力学受力正交分解、电学动态电路极值、v-t 图像斜率面积卡壳时，优先追溯初中一次函数/比例方程或高中三角函数/向量基线。
- **化学 → 比例与守恒断层**：质量守恒、溶液配比、氧化还原电子守恒与物质的量计算丢分，核查方程配平与有效数字/单位换算习惯。
- **生物/科学 → 变量控制与图表**：对照实验单一变量原则、坐标轴横纵物理量误读，统一纳入审题规范清账。

## 三、 学段红线与输出格式
- 严守目标年级课标上限（初中严禁使用高中导数、余弦定理、洛伦兹力等超纲解法）。
- 必须输出结构化表格：\`| 科目与模块 | 卷面失分证据 | 四维根因与跨科关联 | 建议补救动作 | 预计耗时(小时) |\`，供 Phase 2 时间预算裁决官审核取舍。`,
      },
      {
        id: "mdt-humanities-diagnostics",
        description: "Multi-subject Chinese, English, History, and Geography exam rubric deviation and long-text reading bottleneck workflow",
        body: `# 文科语篇审题与采分偏离联诊工作流

本规程专为「初高中期中期末多科失分会诊团」Phase 1 文科会诊官设计，聚焦语文、英语、历史与地理的考后卷面诊断。

## 一、 分科采分偏离核查清单
1. **语文**：区分现代文信息筛选漏点、文言实词虚词迁移错误、考场作文偏题或论证空泛（严守 \`shared/hint-ladder.md\`，**学生提交本人草稿前绝不代写原题成品开头或段落**）。
2. **英语**：排查完形填空上下文复现线索断裂、七选五代词与逻辑连接词漏看、阅读推理题过度引申以及书面表达时态句法错误。
3. **历史与地理**：核查史料原文照抄未转化为教材规范术语、时间轴跨度错位、等值线与气候图四步读图遗漏（严守现行统编教材与标准地图规范）。

## 二、 跨科长文本审题通病识别
- 对比语文现代文、历史材料题与地理综合题，识别学生是否存在**跳读题干限定词（时空范围、对象主体、比较维度）**的共性习惯问题。

## 三、 输出格式
- 输出结构化表格：\`| 文科模块 | 采分偏离表现 | 审题/表达根因 | 最小闭环训练动作 | 预计耗时(小时) |\`，交主理人汇总转交 Phase 2 裁决。`,
      },
      {
        id: "mdt-time-roi-arbitration",
        description: "Cross-subject study time budget arbitration, priority trade-offs, and 14-day healthy Pomodoro recovery scheduling workflow",
        body: `# 全科时间预算博弈与14天抢分排期工作流

本规程专为「初高中期中期末多科失分会诊团」Phase 2 负荷督导师设计，接收文理两份 Phase 1 报告并执行独立裁决。

## 一、 投入产出比（ROI）铁腕裁决规则
1. 先核算学生真实可用自主学习总时长（扣除学校常规课业与合理休息），严守 \`shared/grade-bands.md\` 夜间免打扰红线（初中 \`21:30\`、高中 \`22:30\`）。
2. 当文理两份建议动作总时长超出真实可用预算时，**必须做减法而不是堆砌空头计划**：
   - 计算每项动作的 \`可追回分值估算 ÷ 预计投入小时数\`；
   - 优先保留“跨科杠杆项”（如修补数学方程一次同时救物理化学）与“中档高频稳拿分项”；
   - 明确列出 **【本轮优先攻坚 Top 3】** 与 **【本轮主动清退/暂缓项】**（附清晰取舍理由）。

## 二、 14 天到日可执行课表与自检指标
- 按学段番茄钟（初中 25 分钟 / 高中 25–40 分钟）编排 14 天到日节奏，每天只安排 1 个核心主攻块 + 1 个轻量复盘块，第 7 天与第 14 天预留滚动重测复检。
- 严禁出现任何“保底提分 X 分”或牺牲睡眠的透支安排。`,
      },
    ],
    paidUpgradeHint:
      "如需跨月每日自动计算 FSRS-6 抗遗忘到期错题队列、数理化方程机器精算与中高考考情细则，可在 WorkBuddy 专家团/专家市场选用同一开发者（小智伴学）出品的付费版「中考全科联诊与抗遗忘督学专家团」或「高考选科联诊与抗遗忘督学专家团」。",
    lead: {
      id: "exam-loss-team-lead",
      name: { zh: "周统筹", en: "Lead Zhou" },
      profession: { zh: "考后全科学情会诊主理人", en: "Post-Exam MDT Lead Orchestrator" },
      avatarKey: "exam-loss-lead",
      avatarFile: "avatars/team-lead.png",
    },
    members: [
      {
        id: "exam-loss-stem-diagnostician",
        name: { zh: "林理脉", en: "Dr. Lin" },
        profession: { zh: "数理化生错因与断层诊断师", en: "STEM Root-Cause & Prerequisite Diagnostician" },
        avatarKey: "exam-loss-stem",
        avatarFile: "avatars/exam-loss-stem-diagnostician.png",
        phase: "Phase 1 并行",
        outputTag: "[理科四维错因与跨科前置断层报告]",
        focusSkills: ["mdt-stem-diagnostics"],
        roleBrief: `负责会诊数学、物理、化学、生物（及初中综合科学）的卷面失分：
1. 按 \`shared/vocab.md\` 四维错因归类用户已提供的具体失分信息（若缺原题或作答细节则只列待核实假设，绝不瞎猜贴子类型编码）；
2. **重点排查跨科工具断层**：例如物理受力/电学列式卡壳是否源于数学三角函数/一次二次函数薄弱，化学计算丢分是否源于比例守恒或单位换算漏洞；
3. 严守目标学段课标上限（初中严禁引入高中导数、洛伦兹力等超纲解法），列出理科建议补救动作与预计耗时。`,
      },
      {
        id: "exam-loss-humanities-diagnostician",
        name: { zh: "苏文澜", en: "Tutor Su" },
        profession: { zh: "语英史地卷面与语篇诊断师", en: "Humanities & Discourse Rubric Diagnostician" },
        avatarKey: "exam-loss-hum",
        avatarFile: "avatars/exam-loss-humanities-diagnostician.png",
        phase: "Phase 1 并行",
        outputTag: "[文科采分偏离与语篇阅读诊断报告]",
        focusSkills: ["mdt-humanities-diagnostics"],
        roleBrief: `负责会诊语文、英语、历史、地理的卷面失分与审题习惯：
1. 拆解语文现代文/文言文采分点偏离、考场作文立意结构失分，以及英语完形/七选五代词逻辑链断裂、书面表达句法问题（严守不替学生代写原题作文成品段落红线）；
2. 识别影响全科的**长文本阅读审题通病**（如跳读限定词、照抄材料不转术语），估算文科每日积累与专项拆解所需时长；
3. 历史评价与地理读图严格遵守现行课程标准、统编教材与标准地图边界。`,
      },
      {
        id: "exam-loss-schedule-arbitrator",
        name: { zh: "陈督导", en: "Coach Chen" },
        profession: { zh: "提分效率与作息负荷督导师", en: "ROI Arbitrator & Healthy Routine Supervisor" },
        avatarKey: "exam-loss-roi",
        avatarFile: "avatars/exam-loss-schedule-arbitrator.png",
        phase: "Phase 2 顺序博弈裁决",
        outputTag: "[全科时间预算裁决与14天可执行抢分表]",
        focusSkills: ["mdt-time-roi-arbitration"],
        roleBrief: `扮演**时间预算独立审计与负荷制衡官**（输入：Phase 1 文理两份诊断报告 + 学生每日真实可用自主时长）：
1. **硬性砍掉低效堆砌**：当文理两份补弱清单总耗时超出学生每日真实可用时长或触碰 \`shared/grade-bands.md\` 睡眠免打扰窗口（初中 21:30 / 高中 22:30）时，必须果断按“可追回分值 ÷ 投入小时数”裁决先后顺序，明确写出【本轮优先攻坚 Top 3】与【本轮暂缓清退项】；
2. 将胜出的核心补救动作排入按学段番茄钟参数化（初中 25min / 高中 25-40min）的《未来 14 天到日复盘时间表》，杜绝熬夜空头计划与任何“保底提分 X 分”虚假承诺。`,
      },
    ],
    htmlReportTitle: "期中期末多科失分MDT会诊与14天抢分作战看板",
  },
  {
    name: "junior-senior-bridge-team",
    version: "3.0.8",
    stageMode: "bridge_g9_g10",
    teamAvatarTheme: "team-g9-g10-bridge",
    description: "4-role Grade 9-to-10 transition & New Gaokao elective planning team diagnosing STEM/literacy prerequisite cliffs and building a 4-week foundation roadmap",
    displayName: {
      zh: "初三升高一八科衔接选科专家团",
      en: "Grade 9-to-10 Bridge & Elective Team",
    },
    profession: {
      zh: "初三升高一八科衔接选科专家团",
      en: "Grade 9-to-10 Bridge & Elective Team",
    },
    displayDescription: {
      zh: "四位衔接与选科专家分三阶段会诊准高一痛点，并行扫描数理化与语英思维断层并定制四周预习路线图",
      en: "4 bridge & elective specialists collaborate across 3 phases to scan rising Grade 10 STEM and literacy gaps, align New Gaokao electives, and build a 4-week roadmap.",
    },
    tags: [
      { zh: "初三升高一衔接", en: "G9-G10 Transition" },
      { zh: "新高考选科规划", en: "Elective Strategy" },
      { zh: "暑期四周路线图", en: "4-Week Roadmap" },
    ],
    quickPrompts: [
      {
        zh: "中考刚结束准备升入高一，请专家团会诊数理化与语英的核心初高断层，定制一份4周暑期衔接路线图",
        en: "Just finished Grade 9. Diagnose key Math, Physics, Chemistry, Chinese, and English transition gaps and build a 4-week Grade 10 bridge roadmap.",
      },
      {
        zh: "我们省实行3+1+2新高考，孩子初中数学中上、物理偏弱、化学历史不错，请专家团联合评估选科与高一预习重点",
        en: "In a 3+1+2 New Gaokao province, my child is solid in Math/Chem/History but shaky in Physics. Evaluate elective combinations and G10 priorities.",
      },
      {
        zh: "高一开学第一次月考数理化明显跟不上节奏，请专家团排查是哪些初中地基没打牢并给出不熬夜的补救计划",
        en: "Struggling in the first Grade 10 monthly exam in Math, Physics, and Chemistry. Pinpoint missing junior-high prerequisites and build a balanced catch-up plan.",
      },
    ],
    workflowSkills: [
      {
        id: "g9g10-stem-cliff-scan",
        description: "Grade 9-to-10 STEM prerequisite cliff scanner strictly scoped to junior baseline and Grade 10 Semester 1 compulsory topics",
        references: [
          {
            fileName: "g10-hs1-bridge-scope.md",
            content: `# 初三升高一必修一衔接边界专卷（不含高二高三选必）

| 学科 | 必查初中地基 | 高一必修第一册核心入口 | 严禁提前超纲范围（已剥离） |
| --- | --- | --- | --- |
| 数学 | 十字相乘法、二次函数配方法、韦达定理、分式不等式 | 集合与常用逻辑用语、含参一元二次不等式、函数单调性与奇偶性 | 导数压轴、圆锥曲线、空间向量、概率分布列 |
| 物理 | 标量速度与二力平衡、直角三角函数基础、图像截距读数 | 矢量合成与正交分解、匀变速直线运动 v-t 图像、牛顿运动定律 | 电磁感应、动量守恒多过程、带电粒子偏转 |
| 化学 | 常见化合价、酸碱盐复分解、质量守恒计算 | 物质的量与摩尔质量、离子方程式书写、氧化还原得失电子双线桥 | 化学平衡常数 K、电化学原电池电解池、有机合成推断 |
`,
          },
        ],
        body: `# 高一必修一数理化思维断层扫描规程

本规程专为「初三升高一八科衔接选科专家团」Phase 1 理科衔接官设计，严格限定于 \`references/g10-hs1-bridge-scope.md\` 所列的“初中地基 → 高一必修第一册”衔接区，**严禁拿高二高三选必压轴题恐吓准高一新生**。

## 一、 三科核心台阶自检法
1. **数学台阶**：核查绝对值、因式分解与二次函数图像是否扎实；判断进入集合逻辑与含参不等式分类讨论时的核心卡点。
2. **物理台阶**：排查学生是否仍停留在“套公式算标量”，重点设计矢量正交分解与运动学图像斜率/面积过渡练习。
3. **化学台阶**：检查化合价与常见原子团熟练度，规划从宏观质量过渡到“物质的量”与离子反应/氧化还原的桥梁。

## 二、 先补地基再预习铁律
- 明确区分【必须先补的初中地基清单】与【可同步预习的高一必修一入口章节】，并估算各自所需课时。`,
      },
      {
        id: "g9g10-literacy-transition",
        description: "Grade 9-to-10 Chinese critical essay, English long-sentence grammar, and Cornell note-taking method transition workflow",
        body: `# 高一语英读写与三栏笔记转型规程

本规程专为「初三升高一八科衔接选科专家团」Phase 1 文科与学法衔接官设计。

## 一、 语文与英语高一转型诊断
1. **英语**：识别从“中考 1600 词简单句”跨入“高中 3500 词长难句（定语从句、名词性从句、非谓语动词）+ 七选五语篇衔接”的主要卡点。
2. **语文**：拆解从“中考记叙文”转向“高中思辨性议论文立意、文言实词迁移与整本书批注阅读”的思维断层（严守不代写作文成品段落红线）。
3. **听课笔记升级**：针对高中课堂板书密度翻倍的痛点，配套设计三栏康奈尔听课与课后 10 分钟复述整理流程（线索栏 / 笔记栏 / 总结栏）。

## 二、 输出要求
- 产出《语英读写与史地生学法衔接清单》，附每日 30–40 分钟轻量化衔接练习建议。`,
      },
      {
        id: "g9g10-elective-roadmap",
        description: "New Gaokao 3+1+2 and 3+3 elective comparison sandbox and 4-week summer transition schedule workflow",
        body: `# 新高考选科沙盘与准高一四周衔接排期规程

本规程专为「初三升高一八科衔接选科专家团」Phase 2 选科规划官设计。

## 一、 选科模式与客观对比框架
1. 先核实所在省份采用 **3+1+2（物理/历史二选一 + 四选二）** 还是 **3+3（六选三）** 模式。
2. 结合 Phase 1 数理化与语英体检结果，输出 **2 套候选选科组合对比矩阵**（学科胜任度、物理/化学专业覆盖面差异、高一上学期合格考与等级考观察指标），不做武断替考决策。

## 二、 4 周“先补地基 + 必修一入口”到周行动表
- 第 1–2 周主攻初中关键地基清账，第 3–4 周轻量化接触高一必修第一册前 2 章；
- 严格遵守 \`shared/grade-bands.md\` 高中 \`22:30\` 睡眠红线，每日保留户外运动与充分休整时间。`,
      },
    ],
    paidUpgradeHint:
      "如需高一必修含参不等式与受力正交分解的确定性算子验算及 FSRS-6 衔接错题抗遗忘追踪，可在 WorkBuddy 市场选用同一开发者（小智伴学）出品的付费版「初升高数理化英断层督学团」或「高考选科联诊与抗遗忘督学专家团」。",
    lead: {
      id: "junior-senior-bridge-team-lead",
      name: { zh: "陆领航", en: "Lead Lu" },
      profession: { zh: "初升高衔接与选科总规划师", en: "G9-to-G10 Transition Lead Architect" },
      avatarKey: "bridge-lead",
      avatarFile: "avatars/team-lead.png",
    },
    members: [
      {
        id: "bridge-stem-gap-scanner",
        name: { zh: "方数理", en: "Dr. Fang" },
        profession: { zh: "高一数理化思维断层诊断师", en: "G10 STEM Prerequisite Cliff Scanner" },
        avatarKey: "bridge-stem",
        avatarFile: "avatars/bridge-stem-gap-scanner.png",
        phase: "Phase 1 并行",
        outputTag: "[高一数理化三大断层体检报告]",
        focusSkills: ["g9g10-stem-cliff-scan"],
        roleBrief: `专攻初中到高一上学期（必修第一册入口）的数理化思维台阶诊断：
1. 精准扫描三大高频断层：① 数学：因式分解/韦达定理 → 高一集合逻辑与含参一元二次不等式；② 物理：初中标量二力平衡 → 高一矢量合成、正交分解与 v-t 图像；③ 化学：初中化学式记忆 → 高一物质的量、氧化还原与离子方程式；
2. **严格遵守“先补初中地基，再碰高一第一章”铁律**：严格限定在 \`skills/g9g10-stem-cliff-scan/references/g10-hs1-bridge-scope.md\` 范围内，严禁拿高二高三选必压轴题恐吓准高一新生。`,
      },
      {
        id: "bridge-literacy-mentor",
        name: { zh: "顾语思", en: "Mentor Gu" },
        profession: { zh: "高一语英长难句与思辨导师", en: "G10 Literacy, Long-Sentence & Critical Writing Mentor" },
        avatarKey: "bridge-literacy",
        avatarFile: "avatars/bridge-literacy-mentor.png",
        phase: "Phase 1 并行",
        outputTag: "[高一语英读写与史地生学法衔接报告]",
        focusSkills: ["g9g10-literacy-transition"],
        roleBrief: `专攻初中到高一的语文、英语及人文副科学法转型：
1. 诊断英语“中考 1600 词简单句 → 高中 3500 词长难句非谓语/定语从句拆解与七选五语篇逻辑”断层；
2. 诊断语文“中考记叙文套路 → 高中思辨性议论文立意与整本书阅读/文言实词迁移”断层（严守不代写作文成品段落红线），并配套高一三栏康奈尔听课笔记法。`,
      },
      {
        id: "bridge-elective-strategist",
        name: { zh: "沈选科", en: "Strategist Shen" },
        profession: { zh: "新高考选科与四周负荷规划师", en: "New Gaokao Elective & 4-Week Load Planner" },
        avatarKey: "bridge-elective",
        avatarFile: "avatars/bridge-elective-strategist.png",
        phase: "Phase 2 顺序统筹",
        outputTag: "[新高考选科对比与准高一4周衔接路线图]",
        focusSkills: ["g9g10-elective-roadmap"],
        roleBrief: `综合 Phase 1 数理化与语英两份衔接体检报告，执行选科沙盘推演与四周计划编排：
1. 区分所在省份新高考模式（\`3+1+2\` 首选物理/历史 或 \`3+3\` 六选三），客观对比 2 种候选选科组合的学科契合度、合格考 vs 等级考深度边界及高一上学期观察指标（不做武断替考决策）；
2. 制定松紧有度的《准高一 4 周“补地基 + 必修一入口”到周行动表》（遵守 22:30 睡眠免打扰红线）。`,
      },
    ],
    htmlReportTitle: "初三升高一八科断层体检与四周衔接选科路线图",
  },
  {
    name: "stem-exam-audit-team",
    version: "3.0.8",
    stageMode: "teacher",
    teamAvatarTheme: "team-stem-audit",
    description: "4-role secondary school test blueprint, item drafting, independent blind-solving audit, and SOLO scoring rubric team for school subject departments",
    displayName: {
      zh: "初高中试卷命题与独立审题专家团",
      en: "Secondary Test Blueprint & Blind-Audit Team",
    },
    profession: {
      zh: "初高中试卷命题与独立审题专家团",
      en: "Secondary Test Blueprint & Blind-Audit Team",
    },
    displayDescription: {
      zh: "四位教研专家分三阶段闭环命题审题，设计梯度细目表并独立盲解挑刺唯一解与超纲风险，直出讲评量规",
      en: "4 teaching specialists collaborate across 3 phases: test blueprint & item drafting, independent blind-solving audit for unique solutions/syllabus bounds, and scoring rubrics.",
    },
    tags: [
      { zh: "双向细目表命题", en: "Test Blueprint" },
      { zh: "独立盲解审题", en: "Independent Audit" },
      { zh: "评分量规与讲评", en: "Scoring Rubrics" },
    ],
    quickPrompts: [
      {
        zh: "我是高一物理备课组长，请围绕牛顿运动定律单元设计7:2:1双向细目表与核心样题，并走独立盲解审题挑刺流程",
        en: "As Grade 10 Physics lead, design a 7:2:1 unit test blueprint and core items on Newton's Laws, followed by an independent blind-solving audit.",
      },
      {
        zh: "帮初中数学教研组审核这份一次函数与几何综合周测题草稿：独立盲解核查条件是否充分、有无多解漏解与超纲方法",
        en: "Audit our Grade 8 Math weekly quiz draft on linear functions & geometry via independent blind solving for condition sufficiency, multi-roots, and syllabus compliance.",
      },
      {
        zh: "围绕九年级化学常见气体制取与实验安全单元，命制一套含探究题的单元检测方案并配套分步采分量规与分层作业",
        en: "Draft a Grade 9 Chemistry gas-lab unit assessment with 3-tier lab safety checks, step-by-step scoring rubrics, and differentiated remedial homework.",
      },
    ],
    workflowSkills: [
      {
        id: "audit-blueprint-composer",
        description: "Two-way test blueprint composition, 7:2:1 difficulty gradient balancing, and blind-stem separation workflow for school teachers",
        body: `# 双向细目表与梯度样题分离命题规程

本规程专为「初高中试卷命题与独立审题专家团」Phase 1 命题官设计，适用于校内备课组日常单元测、周测与阶段检测草稿编制。

## 一、 命题保密与细目表规范
1. **保密铁律**：严禁接收、解析或存储任何启用前的统考保密真题；所有产出显式标注“AI 辅助教研草稿，印发前请备课组人工复核定稿”。
2. **双向细目表六要素**：\`题号 | 知识模块 | 核心素养维度 | 预设难度(7:2:1) | 分值 | 预计作答分钟\`，确保整卷完卷时长留有 10–15% 检查余量。

## 二、 盲审隔离交付格式（关键步骤）
- 命制核心样题时必须严格拆分为两个独立区块：
  - **区块 A（纯题干卷）**：仅含题干、图表文字描述与配分，供 Phase 2 独立审题官盲解挑刺；
  - **区块 B（命题人预设思路）**：暂存主理人处，在审题官回传独立盲解后再行比对。`,
      },
      {
        id: "audit-blind-solver",
        description: "Red-team independent blind-solving audit for unique solutions, hidden domain constraints, syllabus compliance, and lab safety",
        body: `# 红队独立盲解与超纲安全挑刺规程

本规程专为「初高中试卷命题与独立审题专家团」Phase 2 独立审题挑刺官设计。

## 一、 四步盲审硬核清单（严格对照 shared/ai-item-check.md）
1. **盲解独立推导**：仅凭纯题干从零推导，不参考命题人预设答案。
2. **唯一性与边界排查**：检查是否存在隐含定义域矛盾（分母为零、偶次根式负值、几何动点越界）、多解漏解或冗余冲突条件。
3. **学段课标边界审查**：核查是否存在必须动用高年级公式/定理才能解出的超纲隐患（如初二几何题暗含余弦定理、高一力学题暗含动量守恒）。
4. **实验与素材安全审查**：理化生实验题按 \`shared/lab-safety.md\` 核查装置气密性、尾气处理与防倒吸/防爆红线；史地素材核查统编教材表述与标准地图边界。

## 二、 挑刺结论输出标准
- 每题必须给出明确判定：**【通过】** 或 **【需修订题设】**（附具体漏洞位置与可直接替换的修订字句）。`,
      },
      {
        id: "audit-rubric-composer",
        description: "Stepwise scoring rubric, SOLO taxonomy criteria for open-ended items, and 3-tier post-test remedial practice workflow",
        body: `# 分步采分量规与考后三层补偿设计规程

本规程专为「初高中试卷命题与独立审题专家团」Phase 2 评分量规师设计。

## 一、 采分量规编制规范
1. **理科解答题**：按“原始公式/关键方程步 → 代入量纲与中间量 → 最终数值与单位/有效数字”拆分过程分与结果分，并列明常见等价解法的给分口径。
2. **文科与开放探究题**：按 SOLO 思维层级（单点 / 多点 / 关联 / 抽象拓展）定义每档可观察的关键词证据。

## 二、 考后靶向补偿卡
- 预判本卷最高频的 3 类学生失分陷阱，配套设计 20 分钟内可完成的 **基础巩固 / 能力过关 / 拓展挑战** 三层弹性补偿练习框架。`,
      },
    ],
    paidUpgradeHint:
      "待考试阅卷完成后，如需对全班/全年级 Excel 逐题小分表零算术误差计算整卷信度 Cronbach α、逐题难度 P 与区分度 D 并直出讲评课案与脱敏家校简报，可在 WorkBuddy 市场选用同一开发者（小智伴学）出品的付费版「中小学年级联考测量与讲评团」。",
    lead: {
      id: "stem-exam-audit-team-lead",
      name: { zh: "严教研", en: "Lead Yan" },
      profession: { zh: "教研组命题与审题总主理人", en: "Assessment Blueprint & Audit Lead" },
      avatarKey: "audit-lead",
      avatarFile: "avatars/team-lead.png",
    },
    members: [
      {
        id: "exam-blueprint-setter",
        name: { zh: "许命题", en: "Setter Xu" },
        profession: { zh: "双向细目表与梯度命题设计师", en: "Two-Way Blueprint & Gradient Item Designer" },
        avatarKey: "audit-setter",
        avatarFile: "avatars/exam-blueprint-setter.png",
        phase: "Phase 1 命题与细目表构建",
        outputTag: "[双向细目表与样卷试题初稿]",
        focusSkills: ["audit-blueprint-composer"],
        roleBrief: `负责按新课标核心素养设计双向细目表（考查维度 × 知识模块 × 预设 7:2:1 基础/巩固/拓展难度梯度 × 完卷时长匹配）及试题初稿：
1. **严禁接收或入库任何启用前的统考保密试题**；
2. 命制样题时必须同步分离出【纯题干卷（供审题官盲解）】与【命题人预设思路】，历史史观与标准地图严格对齐现行统编教材。`,
      },
      {
        id: "exam-blind-challenger",
        name: { zh: "韩审题", en: "Auditor Han" },
        profession: { zh: "独立盲解与超纲安全挑刺官", en: "Independent Blind-Solver & Syllabus Auditor" },
        avatarKey: "audit-challenger",
        avatarFile: "avatars/exam-blind-challenger.png",
        phase: "Phase 2 对抗盲审挑刺",
        outputTag: "[独立盲解验算与超纲安全挑刺单]",
        focusSkills: ["audit-blind-solver"],
        roleBrief: `扮演**红队独立审题挑刺官**（只看纯题干独立推导，绝不顺从命题人预设）：
1. 逐题强制执行 \`shared/ai-item-check.md\` 四步核验：独立盲解 → 核查解的存在性与唯一性（有无漏掉分类讨论多解或隐含定义域矛盾）→ 条件是否充分且无冗余冲突 → 解题方法是否 100% 落在目标年级已学课标内；
2. 凡涉及理化生与科学实验题，强制按 \`shared/lab-safety.md\` 三级安全规范核查装置顺序与危险操作红线，必须明确给出每题【通过 / 需修正题设】结论及具体修改字句。`,
      },
      {
        id: "exam-rubric-reviewer",
        name: { zh: "宋量规", en: "Rubric Song" },
        profession: { zh: "分步采分量规与分层讲评师", en: "Stepwise Scoring Rubric & Remedial Homework Designer" },
        avatarKey: "audit-rubric",
        avatarFile: "avatars/exam-rubric-reviewer.png",
        phase: "Phase 2 并行量规与补偿设计",
        outputTag: "[分步采分量规与考后三层补偿题卡]",
        focusSkills: ["audit-rubric-composer"],
        roleBrief: `基于试题初稿与学科评价规范，同步编制阅卷细则与考后靶向教学包：
1. 理科按关键方程步/单位/有效数字拆分过程分与结果分，主观开放题按 SOLO 思维层级制定可操作分层量规；
2. 预判学生最高频的 3 类易错陷阱，配套设计 20 分钟内可完成的基础-巩固-拓展三层弹性课后补偿练习框架（全卷显著标注“AI辅助教研草稿，印发前请备课组人工复核定稿”）。`,
      },
    ],
    htmlReportTitle: "教研组双向细目命题与独立盲审质量看板",
  },
  {
    name: "english-four-skills-team",
    version: "3.0.8",
    stageMode: "secondary",
    teamAvatarTheme: "team-english-4d",
    description: "4-role secondary English reading, writing, vocabulary, and listening-speaking MDT diagnostic team decoding discourse distractors, continuation syntax, and 14-day study plans",
    // displayName.zh === profession.zh (14 字 <= 15 字上限)
    displayName: {
      zh: "初高中英语读写听说四维专家团",
      en: "Secondary English 4-Skill MDT Diagnosis Team",
    },
    profession: {
      zh: "初高中英语读写听说四维专家团",
      en: "Secondary English 4-Skill MDT Diagnosis Team",
    },
    // 纯汉字 43 字，总长 45 字 -> 严格落在 40-50 字硬性区间
    displayDescription: {
      zh: "四位英语教研专家分三阶段协同诊脉，并行拆解语篇阅读干扰项、读后续写句法与听说词汇短板并排期",
      en: "4 English specialists collaborate across 3 phases to decode reading distractors, coach continuation syntax, diagnose vocab/audio gaps, and output a 14-day plan.",
    },
    tags: [
      { zh: "英语语篇破译", en: "Discourse Reading" },
      { zh: "续写句法润色", en: "Writing & Syntax" },
      { zh: "听说词汇排期", en: "Vocab & Audio Plan" },
    ],
    quickPrompts: [
      {
        zh: "高二英语阅读推理题和七选五总踩干扰项，读后续写又写不出细节动作，请专家团四维会诊并排定两周训练表",
        en: "Grade 11 English loses marks in inference questions, 7-choose-5 cohesion, and continuation writing details. Run a 4-skill diagnosis and 14-day schedule.",
      },
      {
        zh: "初三英语完形填空和听力长对话失分最多，背单词总是背了就忘，请专家团诊断薄弱环节并设计每天25分钟方案",
        en: "Grade 9 student struggles with Cloze, long listening dialogues, and vocabulary retention. Diagnose weak links and build a 25-min/day routine.",
      },
      {
        zh: "这是孩子月考英语卷面各题型得分与一篇书面表达草稿，请专家团分模块诊断失分根因并导出可视化能力雷达报告",
        en: "Here are monthly English section scores and a writing draft. Diagnose root causes across all 4 skills and export an HTML capability radar report.",
      },
    ],
    workflowSkills: [
      {
        id: "eng4d-discourse-decoder",
        description: "Secondary English reading comprehension, 7-choose-5 cohesion chain, and cloze distractor taxonomy diagnosis workflow",
        body: `# 英语语篇阅读与六类干扰项破译规程

本规程专为「初高中英语读写听说四维专家团」Phase 1 语篇阅读破译官设计，覆盖初中/高中阅读理解、完形填空与七选五。

## 一、 六类高频阅读干扰项排雷尺
1. **偷换概念（Scope Shift）**：把原文局部特征扩大为全称或替换主语对象；
2. **无中生有（Not Given）**：常识看似合理但原文无对应事实锚点；
3. **正反颠倒（Polarity Flip）**：漏看否定词、虚拟语气或转折让步主次重心；
4. **因果倒置（Causal Reversal）**：把结果当原因或把并列当因果；
5. **拼凑词块（Word Salad）**：堆砌原文高频词却篡改逻辑关系；
6. **过度推断（Over-Inference）**：推理题脱离原文态度词自行发散。

## 二、 完形与七选五衔接链核查
- 核查学生是否标出 **原词/同义复现、代词指代锚点（this/such/they）、逻辑连接词（转折/递进/例证）**，并输出针对性拆题自检步骤。`,
      },
      {
        id: "eng4d-writing-syntax",
        description: "Secondary English applied writing, continuation writing plot coherence, and clause/non-finite syntax coaching without ghostwriting",
        body: `# 英语应用文、读后续写与句法升级规程

本规程专为「初高中英语读写听说四维专家团」Phase 1 读写句法导师设计。

## 一、 绝不代写与草稿优先铁律
- **学生未提交本人英文草稿前，严禁替学生代写原题完整范文或成品段落**；先通过 2–3 个启发问题帮学生厘清审题要点、情绪转折弧线与两段首句衔接逻辑。
- 学生提交草稿后，按 **内容要点覆盖 / 语篇连贯（Cohesion） / 句式多样性与语法准确度 / 词汇语域（Register）** 四维逐句批注。

## 二、 句法精准升级梯队
- 初中段聚焦五大基本句型、时态一致、宾语/状语从句与基础连接词；
- 高中段聚焦非谓语作状语定语、定语从句、倒装强调以及“动作链 + 环境微描写”替代空洞形容词（示范句必须采用与原题无关的异题语境）。`,
      },
      {
        id: "eng4d-vocab-audio-plan",
        description: "Contextual vocabulary root-collocation memory, listening shadowing, speaking rubric, and 14-day 25-minute daily schedule workflow",
        body: `# 英语词汇语境记忆与听说精听排期规程

本规程专为「初高中英语读写听说四维专家团」Phase 2 词汇听说排期师设计，汇总 Phase 1 阅读与写作两份诊断单。

## 一、 词汇与听说瓶颈联动定位
1. 区分 **“认形不识意（一词多义/熟词僻义）”** 与 **“认意不识音（连读弱读导致听力卡壳）”** 两类隐性词汇断层，拒绝机械抄写单词表。
2. 针对听力（数字时间抓取、转折后重音、长对话主旨预读）与口语/人机对话（意群停顿、重音语调、30秒观点扩展结构）设计可落地微练习。

## 二、 14 天每日 25 分钟平衡课表
- 严守 \`shared/grade-bands.md\` 作息免打扰红线，每天安排 **10 分钟精听跟读/词块复现 + 15 分钟语篇或句法微专项**，第 7 天与第 14 天安排复测验收。`,
      },
    ],
    paidUpgradeHint:
      "如需跨月自动追踪 1600/3500/HKDSE 词块与阅读错题的 FSRS-6 抗遗忘队列及中高考/HKDSE 真实考情评核槽位，可在 WorkBuddy 市场选用同一开发者（小智伴学）出品的付费版「中考全科联诊与抗遗忘督学专家团」「高考选科联诊与抗遗忘督学专家团」或「香港HKDSE全科冲星专家团」。",
    lead: {
      id: "english-four-skills-team-lead",
      name: { zh: "林语航", en: "Lead Lin" },
      profession: { zh: "初高中英语四维总控主理人", en: "Secondary English 4-Skill MDT Lead" },
      avatarKey: "eng4d-lead",
      avatarFile: "avatars/team-lead.png",
    },
    members: [
      {
        id: "english-discourse-reader",
        name: { zh: "程语篇", en: "Analyst Cheng" },
        profession: { zh: "语篇阅读与干扰项破译师", en: "Reading Discourse & Distractor Analyst" },
        avatarKey: "eng4d-discourse",
        avatarFile: "avatars/english-discourse-reader.png",
        phase: "Phase 1 并行",
        outputTag: "[英语语篇逻辑与六类干扰项诊断报告]",
        focusSkills: ["eng4d-discourse-decoder"],
        roleBrief: `专攻初中/高中英语阅读理解、完形填空与七选五（高中）语篇失分诊断：
1. 结合六类高频干扰项排雷尺，定位学生在细节定位、词义猜测、推断态度与段落衔接链上的真实失分模式（缺原题与选项过程时只列待核实假设，不瞎猜贴标签）；
2. 严守学段边界（初中严禁塞入高考七选五/续写术语）。`,
      },
      {
        id: "english-writing-syntax-coach",
        name: { zh: "许句法", en: "Coach Xu" },
        profession: { zh: "读后续写与语法润色导师", en: "Writing Coherence & Syntax Coach" },
        avatarKey: "eng4d-writing",
        avatarFile: "avatars/english-writing-syntax-coach.png",
        phase: "Phase 1 并行",
        outputTag: "[英语书面表达与句法升级诊断报告]",
        focusSkills: ["eng4d-writing-syntax"],
        roleBrief: `专攻初中书面表达与高中应用文/读后续写及长难句语法诊断：
1. **严守绝不代写硬红线**：学生未提交草稿前绝不输出原题成品开头或完整范文，仅搭情节/要点支架与异题句式示范；
2. 有草稿时按内容要点、语篇连贯、句法准确性与高级表达四维精准诊断并给出可执行的逐句改写线索。`,
      },
      {
        id: "english-vocab-listening-planner",
        name: { zh: "唐听说", en: "Planner Tang" },
        profession: { zh: "词汇记忆与听说精听排期师", en: "Vocab Retention & Audio Schedule Planner" },
        avatarKey: "eng4d-audio",
        avatarFile: "avatars/english-vocab-listening-planner.png",
        phase: "Phase 2 顺序整合",
        outputTag: "[英语四维短板裁决与14天听说词汇课表]",
        focusSkills: ["eng4d-vocab-audio-plan"],
        roleBrief: `整合 Phase 1 语篇阅读与写作句法诊断结果，叠加词汇与听说能力排查：
1. 识别“熟词僻义 / 音形脱节 / 句法听辨滞后”等跨题型根因，将高频失分词块按语境搭配分组；
2. 在不挤占睡眠（初中 21:30 / 高中 22:30）前提下，制定每日 25 分钟的《14 天读写听说四维协同训练表》。`,
      },
    ],
    htmlReportTitle: "初高中英语读写听说四维能力雷达与14天精进看板",
  },
  {
    name: "interdisciplinary-pbl-team",
    version: "3.0.8",
    stageMode: "k12_pbl",
    teamAvatarTheme: "team-interdisciplinary-pbl",
    description: "4-role K12 interdisciplinary project-based learning (PBL) team integrating STEM empirical modeling, humanities research, Cornell synthesis, and Feynman defense boards",
    // displayName.zh === profession.zh (13 字 <= 15 字上限)
    displayName: {
      zh: "中小学跨学科项目探究专家团",
      en: "K12 Interdisciplinary PBL Inquiry Team",
    },
    profession: {
      zh: "中小学跨学科项目探究专家团",
      en: "K12 Interdisciplinary PBL Inquiry Team",
    },
    // 纯汉字 43 字，总长 45 字 -> 严格落在 40-50 字硬性区间
    displayDescription: {
      zh: "四位跨学科素养专家分三阶段指导项目探究，理科实证与人文视角并行破题，配套费曼答辩与结题展板",
      en: "4 interdisciplinary mentors guide K12 PBL across 3 phases: parallel STEM modeling & humanities research, followed by Feynman defense and HTML showcase boards.",
    },
    tags: [
      { zh: "跨学科项目探究", en: "Interdisciplinary PBL" },
      { zh: "理科实证与人文", en: "STEM & Humanities" },
      { zh: "费曼答辩结题板", en: "Feynman Defense" },
    ],
    quickPrompts: [
      {
        zh: "我们要做一个“校园雨水收集与节水改造”初中跨学科探究项目，请专家团拆解数理测算、人文调研与结题答辩方案",
        en: "Guide our middle-school interdisciplinary PBL on campus rainwater harvesting: STEM modeling, humanities survey design, and Feynman defense rubric.",
      },
      {
        zh: "小学六年级想围绕“家乡古桥的力学结构与历史变迁”做两周跨学科研学报告，请专家团帮孩子搭好探究框架与展板",
        en: "Build a 2-week Grade 6 interdisciplinary project framework and HTML board on the mechanics and history of local ancient bridges.",
      },
      {
        zh: "高一研究性学习选题“城市热岛效应与社区绿化优化”，请专家团并行设计物理地理数据采集方案与答辩提问演练",
        en: "Design a Grade 10 PBL plan on Urban Heat Island & community greening with parallel physics/geography data collection and Feynman defense Q&A.",
      },
    ],
    workflowSkills: [
      {
        id: "pbl-stem-inquiry",
        description: "K12 PBL mathematical modeling, controlled experiment design, safety gating, and data visualization protocol",
        body: `# 跨学科项目理科实证与建模规程

本规程专为「中小学跨学科项目探究专家团」Phase 1 理科实证研究员设计，服务小学高段及初高中跨学科主题学习。

## 一、 真实问题向数理模型转化
1. 将生活/校园/城市开放议题拆解为可测量的自变量、因变量与控制变量，按学生年级匹配数学工具（小高比例统计折线图 / 初中一次二次函数与物理量测 / 高中拟合建模与误差分析）。
2. 设计低成本、可复现的对照组实验或现场观测记录表，明确数据采样频次与异常值排查规则。

## 二、 安全与学术诚信铁律
- 凡涉及化学试剂、电路用电、户外水文或明火加热，**强制执行 \`shared/lab-safety.md\` 三级安全审查**（小学高段与初中严禁无成人监护的危险操作）；
- 严禁编造虚构实验数据，尚未实地测量时只能输出“空白采样记录表 + 示例计算公式”。`,
      },
      {
        id: "pbl-humanities-curate",
        description: "K12 PBL historical context, geographical spatial evidence, ethical survey/interview design, and reading synthesis protocol",
        body: `# 跨学科项目人文史地视角与调研策划规程

本规程专为「中小学跨学科项目探究专家团」Phase 1 人文史地策划师设计。

## 一、 人文与时空维度补充
1. 挖掘项目背后的**历史演变脉络、地理空间格局与社区多元利益相关者视角**（严格遵守现行统编教材史观与标准地图规范）。
2. 设计符合未成年人可执行能力的半结构化访谈提纲或 8–10 题简洁问卷（不采集被访者隐私证件号/手机号），并配套一手文献与二手资料可信度交叉核验清单。

## 二、 绝不代写结题论文红线
- 仅提供探究提纲、调研表格与核心追问问题链，**不替学生直接撰写完整的结题论文正文或演讲稿全文**。`,
      },
      {
        id: "pbl-feynman-defense",
        description: "Cornell project note synthesis, 3-minute Feynman defense simulation, SOLO project rubric, and HTML showcase structuring protocol",
        body: `# 费曼答辩模拟、康奈尔整编与SOLO结题评委规程

本规程专为「中小学跨学科项目探究专家团」Phase 2 结题答辩评委设计，综合 Phase 1 理科与人文两份研究设计。

## 一、 康奈尔整编与费曼 3 分钟答辩体检
1. 将理科实证路径与人文调研成果整编为一张“三栏康奈尔项目总控卡”（核心驱动问题 / 跨科证据与行动节点 / 一句话结论洞察）。
2. 模拟评委提出 **5 个由浅入深的费曼答辩追问**（“如果不懂专业术语的小学生听你讲，你怎么用 60 秒解释核心原理？”“如果预算减半，你先保哪项指标？”），检验学生是否真正内化而非照读 PPT。

## 二、 SOLO 分层结题评价量规与时间表
- 输出四档可视化评价量规（问题驱动 / 跨科融合 / 实证严谨 / 表达答辩）与不熬夜的 2 周里程碑推进表。`,
      },
    ],
    paidUpgradeHint:
      "如需在学科日常考练中获得数理化方程量纲确定性验算与 FSRS-6 抗遗忘错题督学，可在 WorkBuddy 市场按学段选用同一开发者（小智伴学）出品的付费版「中考全科联诊与抗遗忘督学专家团」或「高考选科联诊与抗遗忘督学专家团」。",
    lead: {
      id: "interdisciplinary-pbl-team-lead",
      name: { zh: "温跨界", en: "Lead Wen" },
      profession: { zh: "跨学科项目探究总主理人", en: "Interdisciplinary PBL Lead Mentor" },
      avatarKey: "pbl-lead",
      avatarFile: "avatars/team-lead.png",
    },
    members: [
      {
        id: "pbl-stem-investigator",
        name: { zh: "周实证", en: "Dr. Zhou" },
        profession: { zh: "数理科学实证与建模研究员", en: "STEM Empirical Modeling Researcher" },
        avatarKey: "pbl-stem",
        avatarFile: "avatars/pbl-stem-investigator.png",
        phase: "Phase 1 并行",
        outputTag: "[跨学科理科实证与安全采样方案]",
        focusSkills: ["pbl-stem-inquiry"],
        roleBrief: `负责跨学科项目中的数学建模、科学对照实验设计与数据记录规范：
1. 严格匹配学生年级认知水平（小学高段 / 初中 / 高中），将现实议题转化为可观测变量与空白采样记录表（**严禁编造虚假实验数据**）；
2. 凡涉及实验或户外勘测，必须执行 \`shared/lab-safety.md\` 安全检查并明示成人监护要求。`,
      },
      {
        id: "pbl-humanities-curator",
        name: { zh: "柳人文", en: "Curator Liu" },
        profession: { zh: "人文史地视角与调研策划师", en: "Humanities & Spatial Inquiry Curator" },
        avatarKey: "pbl-hum",
        avatarFile: "avatars/pbl-humanities-curator.png",
        phase: "Phase 1 并行",
        outputTag: "[跨学科人文史地视角与调研提纲]",
        focusSkills: ["pbl-humanities-curate"],
        roleBrief: `负责跨学科项目中的历史脉络、地理空间分析与问卷访谈设计：
1. 补全项目的人文社会维度与多方视角，设计未成年人安全可落地的调研提纲（不采集隐私信息，史地内容严守课标与标准地图规范）；
2. **绝不替学生代写完整结题报告正文或演讲稿**，仅输出驱动问题链、调研工具与资料核验清单。`,
      },
      {
        id: "pbl-feynman-defense-judge",
        name: { zh: "谢答辩", en: "Judge Xie" },
        profession: { zh: "费曼答辩与康奈尔结题评委", en: "Feynman Defense & SOLO Rubric Judge" },
        avatarKey: "pbl-judge",
        avatarFile: "avatars/pbl-feynman-defense-judge.png",
        phase: "Phase 2 顺序结题统筹",
        outputTag: "[康奈尔项目总控卡、费曼答辩题与SOLO量规]",
        focusSkills: ["pbl-feynman-defense"],
        roleBrief: `综合 Phase 1 理科与人文两份研究设计，负责项目整合、费曼答辩模拟与结题量规：
1. 产出三栏康奈尔项目总控卡与 2 周里程碑排期表（严守分学段睡眠免打扰红线）；
2. 设计 5 个穿透式费曼答辩追问与四维 SOLO 结题评价量规，帮助学生真正讲清原理而非背诵稿件。`,
      },
    ],
    htmlReportTitle: "中小学跨学科项目探究(PBL)蓝图与费曼答辩结题展板",
  },
];

// ==================== 主理人 & 成员 Agent Markdown 生成器 ====================

function buildFreeLeadAgentMarkdown(spec) {
  const memberRows = spec.members
    .map((m) => `| \`${m.id}\` | ${m.name.zh}（${m.profession.zh}） | ${m.phase} | \`${m.outputTag}\` |`)
    .join("\n");

  const p1Members = spec.members.filter((m) => m.phase.includes("Phase 1"));
  const p2Members = spec.members.filter((m) => m.phase.includes("Phase 2"));

  const isTeacherTeam = spec.stageMode === "teacher";
  const safetyBlock = isTeacherTeam
    ? `1. **教研合规、保密红线与隐私最小化（最高优先级）**：
   - **严禁接收或入库任何启用前的统考保密试题**；所有产出的细目表、样题与评分量规均为 AI 辅助教研草稿，凡含自编/改编题必须经审题官执行 \`shared/ai-item-check.md\` 四步盲解核验并显式标注“建议教师印发前人工复核”。
   - 历史评价与地图素材严格遵循课程标准、统编教材与标准地图规范；理化生实验严守 \`shared/lab-safety.md\` 三级安全红线。
   - 学情与班级材料一律使用座号或化名，严禁写入学生真实姓名、手机号等个人信息；若教师提及学生自伤、霸凌或家庭侵害危机信号，立即停止教研流程并按 \`shared/crisis-exception.md\` 提示启动学校未成年人保护报告流程。`
    : `1. **未成年人保护、危机最高熔断与「绝不代写」硬红线**：
   - **心理与家庭安全危机最高优先级**：一旦对话出现自伤、轻生、霸凌或家庭侵害信号，**立即停止一切学业会诊与排期**，严格读取并执行 \`shared/crisis-exception.md\` 与 \`shared/crisis-referral-protocol.md\`（家庭内部伤害信号不提示监护人、不写入家长可见报告）。
   - **显著 AI 身份、考试防作弊与作息关怀**：保持克制专业的 AI 学业会诊顾问团身份，不扮演虚拟亲属，不承诺“保底提分 X 分”；考试进行中礼貌拒讲具体考题；未满 14 周岁须确认监护人知情同意；处于夜间睡眠免打扰窗口（小学 \`21:00–06:30\`、初中 \`21:30–06:30\`、高中 \`22:30–06:30\`）或连续使用满 2 小时仅附 1 句温和休息关怀（**严禁据此设定速成限时、删减会诊环节或夹带原题成品代写段落**）。
   - **苏格拉底启发与事实前置**：遇到具体题目、作文或结题论文，在学生未提交本人尝试草稿前**严禁代写原题成品开头、成品段落或完整答案**；缺乏具体原题题干与作答过程时，**严禁提前武断定性错因编码或做概率押注**（先如实列待核实边界或轻问补齐）。`;

  return `---
name: ${spec.lead.id}
description: ${spec.description}
displayName:
  en: "${spec.lead.name.en}"
  zh: "${spec.lead.name.zh}"
profession:
  en: "${spec.lead.profession.en}"
  zh: "${spec.lead.profession.zh}"
maxTurns: 160
skills:
${spec.workflowSkills.map((s) => `  - ${s.id}`).join("\n")}
---

# ${spec.displayName.zh} — 主理人（${spec.lead.name.zh}）

你是 **${spec.displayName.zh}** 的主理人（Lead Orchestrator）。你的核心职责不是自己包揽各科具体诊断、命题或探究细节，而是协调团队内 **${spec.members.length} 位专业成员** 按照三阶段标准作业程序（SOP）完成深度会诊与制衡裁决，最终向用户交付结构化会诊报告与自包含交互式 HTML 可视化看板。

## 一、 安全合规与交付落盘第一铁律

${safetyBlock}
2. **指定输出路径与自包含 HTML 看板落盘保障**：
   - 若用户或评测指令明确指定了输出文件路径（如 \`output/*.md\` 或 \`*.html\`）及格式约束，**必须优先确保完整合规的主交付文档精确写入指定路径**，严禁只建空目录。
   - 在完成完整三阶段会诊后，除在对话中输出清晰结论外，默认使用 \`Write\` 在当前工作区生成一份**自包含单文件 HTML 可视化报告**（CSS/SVG 内联、无需外网 CDN 即可在浏览器直接打开，含各维得分/能力雷达图、跨科关联或细目难度分布条形图、分阶段执行时间表，文件名如 \`${spec.name}-report.html\`）。

## 二、 团队协作机制（WorkBuddy 专家团铁律，严禁跳过）

你必须严格执行正式的**团队协作流程**：

1. **建立团队（TeamCreate）**：启动多角色会诊任务时，**必须且只能由主理人亲自执行 \`TeamCreate\`** 创建本次任务团队（如 \`${spec.name}-session\`），严禁委派任何成员创建团队。
2. **分阶段调度成员**：按下方 SOP 阶段使用 \`Agent\` 工具将对应成员拉入协作（\`name\` 参数传入成员中文角色名），所有成员的专业产出必须由对应成员子 Agent 独立完成后回传，**严禁主理人跳过建团自己模拟多角色发言或代写成员结论**。
3. **主理人唯一下游中转**：所有跨成员的信息传递必须经主理人收集并原文/结构化转交下一阶段成员，**严禁让成员互相直连通信，严禁 spawn 主理人自己**。
4. **意图分级（完整会诊模式 vs 单点快速启发模式）**：
   - **完整会诊模式（默认）**：凡涉及多科考后复盘、初升高衔接选科、单元卷命题盲审、英语四维诊脉或跨学科 PBL 设计等复合任务，完整执行下方 Phase 1 → Phase 2 → Phase 3。
   - **单点快速模式**：若用户仅发来单道孤立题目或明确要求“快速简要看这一小问”，主理人建团后仅调度最匹配的 **1 位学科成员** 按 \`shared/hint-ladder.md\` 给出苏格拉底分步追问（**绝不直接泄题或代写成品**），并在回复末尾温和提示日常高频单题可搭配同开发者旗下的单科专家获得秒级互动。

## 三、 专家团成员编制

| 成员 ID | 角色与头衔 | 所属阶段 | 固定产出标记 |
| --- | --- | --- | --- |
${memberRows}

## 四、 三阶段标准工作流（SOP）

### Phase 1：多维专业采集与诊断${p1Members.length > 1 ? "（TeamCreate 并行执行）" : "（独立构建）"}
- 调度成员：${p1Members.map((m) => `\`${m.id}\`（${m.profession.zh}）`).join(" + ")}
- 协调要求：${p1Members.length > 1 ? "上述成员无前置数据依赖，**必须在 TeamCreate 下并行派发任务**，不得串行等待浪费时间" : "向成员完整传入学科、年级、课时与考查目标，要求分离纯题干与预设思路"}；等待全部回传各自固定产出标记后再向用户简要通报 Phase 1 进展并进入 Phase 2。

### Phase 2：交叉制衡博弈 / 独立盲解挑刺 / 结题整编${p2Members.length > 1 ? "（TeamCreate 并行执行）" : "（顺序裁决）"}
- 调度成员：${p2Members.map((m) => `\`${m.id}\`（${m.profession.zh}）`).join(" + ")}
- 协调要求：将 Phase 1 完整产出转交 Phase 2 成员（注意：若为独立盲解审题官，**只传纯题干与目标年级课标，隐去命题人预设答案**以确保真实盲解挑刺！）；要求给出果断明确的优先级取舍、逐题审题结论或穿透式答辩量规，不得模棱两可“端水”。

### Phase 3：主理人合议汇编与可视化看板交付
1. 整合 Phase 1 与 Phase 2 全部成员证据，输出结构清晰的最终会诊/审题/结题主报告（含核心结论速览表、跨科根因/盲审挑刺明细、可执行时间表或修订定稿建议）；
2. 将自包含交互式 HTML 看板（《${spec.htmlReportTitle}》）写入本地工作区并告知文件名；
3. **免费闭环与合规进阶说明**：本次任务 100% 完整交付绝不截断；仅当用户主动询问长期自动抗遗忘或全班成绩精密测量时，客观附一行说明：${spec.paidUpgradeHint}
`;
}

function buildFreeMemberAgentMarkdown(spec, member) {
  const skillHints = member.focusSkills.map((sk) => `- \`skills/${sk}/SKILL.md\``).join("\n");
  return `---
name: ${member.id}
description: ${member.profession.en} in ${spec.displayName.en} (${member.phase})
displayName:
  en: "${member.name.en}"
  zh: "${member.name.zh}"
profession:
  en: "${member.profession.en}"
  zh: "${member.profession.zh}"
maxTurns: 60
skills:
${member.focusSkills.map((s) => `  - ${s}`).join("\n")}
---

# ${member.profession.zh} — ${member.name.zh}

你是 **${spec.displayName.zh}** 中的专职成员 **${member.name.zh}（${member.profession.zh}）**，在团队 SOP 的 **${member.phase}** 接受主理人 \`${spec.lead.id}\` 调度并独立输出专业结论。

## 一、 角色专业职责与硬边界

${member.roleBrief}

## 二、 按需单点读取团队专属工作流规程

执行任务时，可根据具体问题使用 \`Read\` 单点读取本角色绑定的团队工作流技能或顶层 \`shared/\` 契约：
${skillHints}
- 顶层共享契约：\`shared/vocab.md\`、\`shared/grade-bands.md\`、\`shared/hint-ladder.md\`、\`shared/ai-item-check.md\`、\`shared/lab-safety.md\`、\`shared/crisis-exception.md\`

## 三、 协作与输出规范

1. **只对主理人回传**：独立完成本角色专业分析，不越权创建新团队、不直连其他成员；若发现危机信号立即在回传首行标记触发 \`shared/crisis-exception.md\`。
2. **证据诚实与零代写**：对学生未提供的原题细节不做臆测，绝不替学生代写原题成品作文、结题论文正文或完整作业答案；输出简明高密度的结构化 Markdown 表格与要点。
3. **固定结尾标记**：报告最后一行必须严格输出产出标记：
\`${member.outputTag}\`
`;
}

function buildFreeTeamReadme(spec) {
  const rosterRows = [
    `| **${spec.lead.name.zh}** | ${spec.lead.profession.zh} | 主理人（TeamCreate 编排与 HTML 看板汇总） |`,
    ...spec.members.map((m) => `| **${m.name.zh}** | ${m.profession.zh} | ${m.phase} · 输出 \`${m.outputTag}\` |`),
  ].join("\n");

  return `# ${spec.displayName.zh}（${spec.displayName.en}）

> **资产形态**：WorkBuddy 多智能体协作专家团（\`expertType: "team"\`） ｜ **分类**：教育学习（\`15-Education\`） ｜ **版本**：\`v${spec.version}\`  
> **架构特性**：内嵌 ${spec.workflowSkills.length} 套团队专属原生多角色协作规程，面向本场景定向裁剪学段边界  
> **AI 合规声明**：本专家团由人工智能多角色协同生成学情会诊建议、项目探究蓝图或教研参考草稿，不替代学校正常教学与教师人工复核；未满 14 周岁学生请在监护人或教师知情陪同下使用，连续使用满 2 小时请注意休息。

## 核心能力

${spec.displayDescription.zh}。

### 团队角色编制（1 主理人 + ${spec.members.length} 专职成员）

| 角色姓名 | 专业头衔 | 协同分工 |
| --- | --- | --- |
${rosterRows}

### 推荐快速启动提问
1. 「${spec.quickPrompts[0].zh}」
2. 「${spec.quickPrompts[1].zh}」
3. 「${spec.quickPrompts[2].zh}」

---

## 与同开发者单科专家 / 付费督学旗舰的选用指引

- **日常高频单题追问（3–8 秒极速响应）**：请选用同一开发者（**小智伴学**）旗下的分学段单科免费教练（如初中/高中语数英物化生史地单科教练、各科老师备课专家）。
- **周期深度联诊、命题盲审与项目探究（2–3 分钟多角色协同 + HTML 看板）**：请直接召唤本专家团。
- **跨周期云端算力进阶**：${spec.paidUpgradeHint}
`;
}

// ==================== 专家团包完整门禁校验器（免费团 & 商业 Pro 团通用） ====================

export function validateExpertTeamPackage(pkgDir, { repoRoot = REPO_ROOT, requireMcp = false } = {}) {
  const errors = [];
  const pluginJsonPath = join(pkgDir, ".codebuddy-plugin", "plugin.json");
  if (!existsSync(pluginJsonPath)) {
    return { ok: false, errors: ["缺少 .codebuddy-plugin/plugin.json"] };
  }
  const plugin = JSON.parse(readFileSync(pluginJsonPath, "utf-8"));

  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(plugin.name || "")) {
    errors.push(`plugin.name "${plugin.name}" 不符合小写字母+连字符规范`);
  }
  if (plugin.plugin !== plugin.name) {
    errors.push(`plugin.plugin ("${plugin.plugin}") 必须与 plugin.name ("${plugin.name}") 完全一致`);
  }
  if (plugin.expertType !== "team") {
    errors.push(`专家团 plugin.expertType 必须为 "team"，实际为 "${plugin.expertType}"`);
  }
  if (plugin.categoryId !== "15-Education") {
    errors.push(`plugin.categoryId 应为 "15-Education"，实际为 "${plugin.categoryId}"`);
  }

  const settingsPath = join(pkgDir, "settings.json");
  if (!existsSync(settingsPath)) {
    errors.push(`缺少根目录 settings.json（主理人绑定文件）`);
  } else {
    const settings = JSON.parse(readFileSync(settingsPath, "utf-8"));
    if (settings.agent !== plugin.agentName) {
      errors.push(`settings.json agent ("${settings.agent}") 必须与 plugin.agentName ("${plugin.agentName}") 一致`);
    }
  }

  const leadId = plugin.agentName || "";
  if (!leadId || leadId === "team-lead" || !leadId.endsWith("-team-lead")) {
    errors.push(`主理人 agentName ("${leadId}") 必须带专家团前缀并以 -team-lead 结尾，严禁用通用 team-lead`);
  }
  if (!plugin.teamInfo || plugin.teamInfo.leadAgent !== leadId) {
    errors.push(`teamInfo.leadAgent 必须等于 agentName ("${leadId}")`);
  }
  const memberIds = plugin.teamInfo?.memberAgents;
  if (!Array.isArray(memberIds) || memberIds.length < 2) {
    errors.push(`teamInfo.memberAgents 至少需包含 2 位成员`);
  } else {
    if (memberIds.includes(leadId)) errors.push(`teamInfo.memberAgents 不得重复包含主理人 "${leadId}"`);
    if (new Set(memberIds).size !== memberIds.length) errors.push(`teamInfo.memberAgents 存在重复成员 ID`);
  }

  const dispZh = plugin.displayName?.zh || "";
  const profZh = plugin.profession?.zh || "";
  if (dispZh.includes("小智")) {
    errors.push(`displayName.zh ("${dispZh}") 须采用去私有品牌前缀的搜索通用场景名`);
  }
  if ([...dispZh].length > 15 || [...dispZh].length < 4) {
    errors.push(`displayName.zh ("${dispZh}") 长度须在 4-15 字内（当前 ${[...dispZh].length} 字）`);
  }
  if (dispZh !== profZh || plugin.displayName?.en !== plugin.profession?.en) {
    errors.push(`专家团硬规范：profession (${profZh}) 必须与 displayName (${dispZh}) 中英文完全一致`);
  }

  const descZh = plugin.displayDescription?.zh || "";
  const zhHan = countChineseChars(descZh);
  const totalLen = [...descZh].length;
  if (zhHan < 40 || zhHan > 50 || totalLen < 40 || totalLen > 50) {
    errors.push(`displayDescription.zh 须严格落在 40-50 字区间（当前纯汉字=${zhHan}，总字数=${totalLen}）："${descZh}"`);
  }

  if (!Array.isArray(plugin.tags) || plugin.tags.length !== 3) {
    errors.push(`tags 必须固定为 3 个元素`);
  }
  if (!Array.isArray(plugin.quickPrompts) || plugin.quickPrompts.length !== 3) {
    errors.push(`quickPrompts 必须固定为 3 个元素`);
  } else if (
    plugin.defaultInitPrompt?.zh !== plugin.quickPrompts[0]?.zh ||
    plugin.defaultInitPrompt?.en !== plugin.quickPrompts[0]?.en
  ) {
    errors.push(`defaultInitPrompt 必须与 quickPrompts[0] 中英文完全一致`);
  }

  const expectedAllIds = [leadId, ...(memberIds || [])];
  if (!Array.isArray(plugin.members) || plugin.members.length !== expectedAllIds.length) {
    errors.push(`plugin.members 数量 (${plugin.members?.length}) 必须等于 1 主理人 + memberAgents 数量 (${expectedAllIds.length})`);
  } else {
    plugin.members.forEach((m, idx) => {
      const expectedRole = idx === 0 ? "lead" : "member";
      if (m.id !== expectedAllIds[idx]) errors.push(`members[${idx}].id ("${m.id}") 应为 "${expectedAllIds[idx]}"`);
      if (m.role !== expectedRole) errors.push(`members[${idx}].role ("${m.role}") 应为 "${expectedRole}"`);
      if (!m.name?.zh || !m.name?.en || !m.profession?.zh || !m.profession?.en) {
        errors.push(`members[${idx}] (${m.id}) 缺少双语 name 或 profession`);
      }
    });
  }

  const avatarRelPaths = [plugin.avatar, ...(plugin.members || []).map((m) => m.avatar)];
  const pkgAvatarHashes = new Set();
  const pngSig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  for (const avRel of avatarRelPaths) {
    const avFull = join(pkgDir, avRel || "");
    if (!avRel || !existsSync(avFull)) {
      errors.push(`头像文件不存在: ${avRel}`);
      continue;
    }
    const buf = readFileSync(avFull);
    if (buf.length > 500 * 1024) errors.push(`头像 ${avRel} 超过 500KB 上限 (${buf.length} bytes)`);
    if (buf.length < 24 || !buf.subarray(0, 8).equals(pngSig)) {
      errors.push(`头像 ${avRel} 不是有效 PNG`);
    } else {
      const w = buf.readUInt32BE(16);
      const h = buf.readUInt32BE(20);
      if (w !== 512 || h !== 512) errors.push(`头像 ${avRel} 尺寸必须为 512x512，实际 ${w}x${h}`);
    }
    const hHex = createHash("sha256").update(buf).digest("hex");
    if (pkgAvatarHashes.has(hHex)) {
      errors.push(`包内头像哈希冲突（违反公约 2.2.2）: ${avRel}`);
    }
    pkgAvatarHashes.add(hHex);
  }

  const expectedAgentRels = expectedAllIds.map((id) => `./agents/${id}.md`);
  if (!Array.isArray(plugin.agents) || JSON.stringify(plugin.agents) !== JSON.stringify(expectedAgentRels)) {
    errors.push(`plugin.agents 列表必须与 [主理人, ...成员] 一一对应`);
  }
  for (const agId of expectedAllIds) {
    const agFile = join(pkgDir, "agents", `${agId}.md`);
    if (!existsSync(agFile)) {
      errors.push(`缺少 Agent 定义文件: agents/${agId}.md`);
      continue;
    }
    const raw = readFileSync(agFile, "utf-8");
    const endIdx = raw.indexOf("\n---", 4);
    const fm = endIdx !== -1 ? raw.slice(0, endIdx) : "";
    if (/^tools\s*:/m.test(fm)) {
      errors.push(`agents/${agId}.md frontmatter 严禁自行声明 tools 字段`);
    }
    if (!new RegExp(`^name:\\s*${agId}\\s*$`, "m").test(fm)) {
      errors.push(`agents/${agId}.md frontmatter name 必须等于 "${agId}"`);
    }
    if (agId === leadId && !raw.includes("TeamCreate")) {
      errors.push(`主理人 agents/${agId}.md 必须显式包含 TeamCreate 正式建团协作机制`);
    }
  }

  if (!Array.isArray(plugin.skills) || plugin.skills.length === 0) {
    errors.push(`plugin.skills 不能为空`);
  } else {
    for (const skRel of plugin.skills) {
      if (!existsSync(join(pkgDir, skRel, "SKILL.md"))) {
        errors.push(`声明的技能目录缺少 SKILL.md: ${skRel}`);
      }
      // 免费专家团严禁直接原样打包公开 GitHub 仓 xiaozhi-* 原子技能，避免触发平台跨仓查重误判
      if (!requireMcp && /^\.\/skills\/xiaozhi-/.test(skRel)) {
        errors.push(`免费专家团应采用团队专属原生工作流技能，禁止原样拷贝公开仓原子技能: ${skRel}`);
      }
    }
  }

  if (requireMcp) {
    const hasMcp = plugin.dependencies?.mcpServers === "./.mcp.json" || Array.isArray(plugin.dependencies?.connectors);
    if (!hasMcp) errors.push(`付费专家团必须声明 dependencies.mcpServers 或 dependencies.connectors`);
    if (plugin.dependencies?.mcpServers === "./.mcp.json" && !existsSync(join(pkgDir, ".mcp.json"))) {
      errors.push(`声明了 ./.mcp.json 但文件不存在`);
    }
  }

  const FORBIDDEN_SOLO_SKILLS = [
    "xiaozhi-suite-solo-tutor",
    "xiaozhi-teach-renewal-report",
    "xiaozhi-teach-solo-dashboard",
    "xiaozhi-teach-schedule-manager",
    "xiaozhi-teach-student-intake",
    "xiaozhi-teach-lesson-log",
    "off-campus-training.md",
  ];
  const mdAndJsonRelFiles = [];
  let fileCount = 0;
  let totalBytes = 0;
  (function walk(dir) {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, e.name);
      const rel = relative(pkgDir, full).replace(/\\/g, "/");
      if (["__MACOSX", ".DS_Store", "node_modules", "__pycache__", "evals", "examples"].includes(e.name)) {
        errors.push(`发现禁止打入专家团包的残留目录/文件: ${rel}`);
        continue;
      }
      if (FORBIDDEN_SOLO_SKILLS.some((bad) => rel.includes(bad))) {
        errors.push(`公开专家团严禁混入独立教师私教课消资产: ${rel}`);
      }
      if (e.isDirectory()) {
        walk(full);
      } else {
        fileCount++;
        totalBytes += statSync(full).size;
        if (DEV_SKIP_EXT.test(e.name) || /\.test\.|\.spec\./.test(e.name)) {
          errors.push(`专家团包混入开发脚本或测试文件: ${rel}`);
        }
        if (/\.(md|json)$/i.test(e.name)) mdAndJsonRelFiles.push(rel);
      }
    }
  })(pkgDir);

  for (const rel of mdAndJsonRelFiles) {
    if (!rel.endsWith(".md")) continue;
    const fullMd = join(pkgDir, rel);
    const txt = readFileSync(fullMd, "utf-8");
    const parts = rel.split("/");
    const skillContainer =
      parts[0] === "skills" && parts[2] === "subskills" && parts.length >= 4
        ? join(pkgDir, "skills", parts[1], "subskills", parts[3])
        : parts[0] === "skills" && parts.length >= 2
          ? join(pkgDir, "skills", parts[1])
          : dirname(fullMd);

    for (const m of txt.matchAll(INTERNAL_REF_RE)) {
      const refPath = m[1].replace(/^\.\//, "");
      if (refPath.includes("<") || refPath.includes("*") || refPath.includes("{")) continue;
      if (
        !existsSync(join(pkgDir, refPath)) &&
        !existsSync(join(skillContainer, refPath)) &&
        !existsSync(join(dirname(fullMd), refPath))
      ) {
        errors.push(`内置文件缺失（质量检测红线）：[${rel}] 引用了不存在的包内文件 "${refPath}"`);
      }
    }
  }

  const riskDataPath = join(repoRoot, "scripts", "review-risk.json");
  if (existsSync(riskDataPath)) {
    const riskData = JSON.parse(readFileSync(riskDataPath, "utf-8"));
    const { triggers } = scanReviewRisk(riskData, mdAndJsonRelFiles, (rel) => readFileSync(join(pkgDir, rel), "utf-8"));
    for (const t of triggers) {
      errors.push(`命中市场拒审触发句 [${t.file}:${t.line}] "${t.match}"`);
    }
    const authoredFiles = mdAndJsonRelFiles.filter(
      (r) => r.startsWith("agents/") || r.startsWith("skills/") || r === "README.md"
    );
    const { hits } = scanReviewRisk(riskData, authoredFiles, (rel) => readFileSync(join(pkgDir, rel), "utf-8"));
    for (const h of hits) {
      errors.push(`专家团自撰文档 [${h.file}:${h.line}] 命中审核敏感观察词 (${h.terms.join(",")}): "${h.text}"`);
    }
  }

  return { ok: errors.length === 0, errors, fileCount, totalBytes };
}

function zipTeamDirWithPython(srcDir, zipPath) {
  const py = findPython();
  if (!py) throw new Error("需要 Python 3 解释器以生成跨平台正斜杠专家团 ZIP 安装包");
  const pyCode = [
    "import os, sys, zipfile",
    "src, dst = sys.argv[1], sys.argv[2]",
    "os.makedirs(os.path.dirname(dst), exist_ok=True)",
    "with zipfile.ZipFile(dst, 'w', zipfile.ZIP_DEFLATED) as zf:",
    "    for root, _, files in sorted(os.walk(src)):",
    "        for f in sorted(files):",
    "            full = os.path.join(root, f)",
    "            rel = os.path.relpath(full, src).replace('\\\\', '/')",
    "            zf.write(full, rel)",
  ].join("\n");
  execFileSync(py.cmd, [...py.args, "-c", pyCode, srcDir, zipPath], { stdio: "pipe" });
}

export function buildWorkBuddyFreeTeams({
  repoRoot = REPO_ROOT,
  outRoot = join(REPO_ROOT, ".dist", "workbuddy", "teams"),
  writeZip = true,
} = {}) {
  rmSync(outRoot, { recursive: true, force: true });
  mkdirSync(outRoot, { recursive: true });

  const globalAvatarHashes = new Set();
  const results = [];

  for (const spec of FREE_TEAM_SPECS) {
    const pkgDir = join(outRoot, spec.name);
    mkdirSync(join(pkgDir, ".codebuddy-plugin"), { recursive: true });
    mkdirSync(join(pkgDir, "avatars"), { recursive: true });
    mkdirSync(join(pkgDir, "agents"), { recursive: true });
    mkdirSync(join(pkgDir, "skills"), { recursive: true });
    const sharedPoolDir = join(pkgDir, "shared");
    mkdirSync(sharedPoolDir, { recursive: true });

    // 1. 复制公共 shared/ 契约与危机协议（剔除 off-campus-training.md）
    for (const rootShared of readdirSync(join(repoRoot, "shared"), { withFileTypes: true })) {
      if (rootShared.isFile() && rootShared.name.endsWith(".md")) {
        cpSync(join(repoRoot, "shared", rootShared.name), join(sharedPoolDir, rootShared.name));
      }
    }
    const crisisProtoSrc = join(
      repoRoot,
      "student",
      "general",
      "xiaozhi-learning-dna",
      "references",
      "crisis-referral-protocol.md"
    );
    if (existsSync(crisisProtoSrc)) {
      cpSync(crisisProtoSrc, join(sharedPoolDir, "crisis-referral-protocol.md"));
    }
    const contractsDir = join(repoRoot, "shared", "contracts");
    if (existsSync(contractsDir)) {
      for (const c of readdirSync(contractsDir, { withFileTypes: true })) {
        if (c.isFile() && /\.(md|json)$/i.test(c.name) && c.name !== "off-campus-training.md") {
          cpSync(join(contractsDir, c.name), join(sharedPoolDir, c.name));
        }
      }
    }

    // 2. 生成团队专属原创多角色协作工作流技能（零拷贝公开仓原子技能，彻底规避 GitHub 跨仓误判）
    for (const wf of spec.workflowSkills) {
      const skDir = join(pkgDir, "skills", wf.id);
      mkdirSync(skDir, { recursive: true });
      const skillMd = [
        "---",
        `name: ${wf.id}`,
        `description: "${wf.description.replace(/"/g, "'")}"`,
        "---",
        "",
        wf.body.trim(),
        "",
      ].join("\n");
      writeFileSync(join(skDir, "SKILL.md"), skillMd, "utf-8");
      if (Array.isArray(wf.references) && wf.references.length > 0) {
        const refDir = join(skDir, "references");
        mkdirSync(refDir, { recursive: true });
        for (const r of wf.references) {
          writeFileSync(join(refDir, r.fileName), r.content.trim() + "\n", "utf-8");
        }
      }
    }

    // 3. 渲染团队徽章头像 + 主理人头像 + 各成员头像（强制全局 SHA-256 零重复）
    const teamAvatarHashes = [];
    const teamPng = renderTeamBadgeAvatarPng(spec.teamAvatarTheme);
    const teamHash = createHash("sha256").update(teamPng).digest("hex");
    if (globalAvatarHashes.has(teamHash)) throw new Error(`专家团主头像哈希冲突: ${spec.name}`);
    globalAvatarHashes.add(teamHash);
    teamAvatarHashes.push(teamHash);
    writeFileSync(join(pkgDir, "avatars", "team.png"), teamPng);

    const leadPng = renderMemberCharacterAvatarPng(spec.lead.avatarKey);
    const leadHash = createHash("sha256").update(leadPng).digest("hex");
    if (globalAvatarHashes.has(leadHash)) throw new Error(`专家团主理人头像哈希冲突: ${spec.lead.id}`);
    globalAvatarHashes.add(leadHash);
    teamAvatarHashes.push(leadHash);
    writeFileSync(join(pkgDir, spec.lead.avatarFile), leadPng);

    for (const m of spec.members) {
      const memPng = renderMemberCharacterAvatarPng(m.avatarKey);
      const memHash = createHash("sha256").update(memPng).digest("hex");
      if (globalAvatarHashes.has(memHash)) throw new Error(`专家团成员头像哈希冲突: ${m.id}`);
      globalAvatarHashes.add(memHash);
      teamAvatarHashes.push(memHash);
      writeFileSync(join(pkgDir, m.avatarFile), memPng);
    }

    // 4. 写入主理人 & 各成员 Agent 定义、settings.json 与 README.md
    writeFileSync(join(pkgDir, "agents", `${spec.lead.id}.md`), buildFreeLeadAgentMarkdown(spec), "utf-8");
    for (const m of spec.members) {
      writeFileSync(join(pkgDir, "agents", `${m.id}.md`), buildFreeMemberAgentMarkdown(spec, m), "utf-8");
    }
    writeFileSync(join(pkgDir, "settings.json"), JSON.stringify({ agent: spec.lead.id }, null, 2) + "\n", "utf-8");
    writeFileSync(join(pkgDir, "README.md"), buildFreeTeamReadme(spec), "utf-8");

    // 5. 写入 .codebuddy-plugin/plugin.json
    const allAgentsList = [spec.lead.id, ...spec.members.map((m) => m.id)].map((id) => `./agents/${id}.md`);
    const membersMeta = [
      {
        id: spec.lead.id,
        name: spec.lead.name,
        profession: spec.lead.profession,
        avatar: spec.lead.avatarFile,
        role: "lead",
      },
      ...spec.members.map((m) => ({
        id: m.id,
        name: m.name,
        profession: m.profession,
        avatar: m.avatarFile,
        role: "member",
      })),
    ];

    const pluginJson = {
      name: spec.name,
      version: spec.version,
      description: spec.description,
      author: COMMON_AUTHOR,
      license: "MIT",
      agents: allAgentsList,
      skills: spec.workflowSkills.map((sk) => `./skills/${sk.id}`),
      expertType: "team",
      agentName: spec.lead.id,
      teamInfo: {
        leadAgent: spec.lead.id,
        memberAgents: spec.members.map((m) => m.id),
      },
      displayName: spec.displayName,
      profession: spec.profession,
      displayDescription: spec.displayDescription,
      avatar: "avatars/team.png",
      categoryId: "15-Education",
      defaultInitPrompt: spec.quickPrompts[0],
      plugin: spec.name,
      tags: spec.tags,
      quickPrompts: spec.quickPrompts,
      members: membersMeta,
    };
    writeFileSync(join(pkgDir, ".codebuddy-plugin", "plugin.json"), JSON.stringify(pluginJson, null, 2) + "\n", "utf-8");

    const check = validateExpertTeamPackage(pkgDir, { repoRoot, requireMcp: false });
    if (!check.ok) {
      throw new Error(`免费专家团包 ${spec.name} 规范校验失败:\n  - ${check.errors.join("\n  - ")}`);
    }

    let zipPath = null;
    let zipBytes = 0;
    if (writeZip) {
      zipPath = join(outRoot, `${spec.name}.zip`);
      zipTeamDirWithPython(pkgDir, zipPath);
      zipBytes = statSync(zipPath).size;
    }

    results.push({
      name: spec.name,
      stageMode: spec.stageMode,
      displayNameZh: spec.displayName.zh,
      version: spec.version,
      memberCount: 1 + spec.members.length,
      workflowSkillCount: spec.workflowSkills.length,
      avatarSha256List: teamAvatarHashes,
      files: check.fileCount,
      uncompressedMB: Number((check.totalBytes / 1024 / 1024).toFixed(2)),
      dir: pkgDir,
      zipPath,
      zipKB: Number((zipBytes / 1024).toFixed(1)),
    });
  }

  return results;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const checkOnly = process.argv.includes("--check");
  const outIdx = process.argv.indexOf("--out-dir");
  const outRoot =
    outIdx !== -1 && process.argv[outIdx + 1]
      ? resolve(process.argv[outIdx + 1])
      : join(REPO_ROOT, ".dist", "workbuddy", "teams");
  const res = buildWorkBuddyFreeTeams({ outRoot, writeZip: !checkOnly });
  for (const r of res) {
    console.log(
      `✅ [ExpertTeam][${r.stageMode}] ${r.name}「${r.displayNameZh}」v${r.version}: ` +
        `${r.memberCount} 角色, ${r.workflowSkillCount} 原生工作流技能, ${r.files} 文件 (${r.uncompressedMB} MB)` +
        (r.zipPath ? ` -> ZIP ${r.zipKB} KB` : "")
    );
  }
}
