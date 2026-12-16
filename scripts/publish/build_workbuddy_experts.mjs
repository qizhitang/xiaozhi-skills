#!/usr/bin/env node
// scripts/publish/build_workbuddy_experts.mjs
// 构建并校验符合 WorkBuddy 开放平台规范 (https://open.workbuddy.cn/docs/expert) 的 v3 分学段·分学科/教师角色 20 款免费智能体专家插件：
//   - 小学高段（1 款）：primary-upper-study-coach（小学五六年级语数英家长伴学教练）
//   - 初中段（7 款）：语 / 数 / 英 / 物 / 化 / 初中科学综合与生地会考 / 初中历史材料与开卷答题
//   - 高中段（7 款）：语 / 数 / 英 / 物 / 化 / 生 / 高中历史地理论述题与读图成因
//   - 校内教师端（5 款）：语文老师 / 数学老师 / 英语老师 / 理化生与科学老师 / 历史地理老师（彻底剥离独立教师私教课消包）
//
// 核心工程特性：
//   1. 1-hop 扁平原子技能挂载（./skills/<atomicSkill>/SKILL.md），公共契约统一去重至顶层 ./shared/
//   2. 物理级跨学段参考库裁剪（公约 2.6.2）：
//      - primary_upper：物理剥离全部 *-hs* 高中专卷与 cohesion-7choose5.md，保留 primary-upper-* 小高专卷
//      - junior：物理剥离全部 *-hs* 高中专卷、cohesion-7choose5.md 与 primary-upper-* 小高专卷
//      - senior：保留全部 *-hs* 高中专卷与 cohesion-7choose5.md，物理剥离 primary-upper-* 小高专卷与初中开卷技能
//      - teacher：保留校内备课全量参考库，严格零混入 teacher/independent/ 私教包与 off-campus-training.md
//   3. 20 张 512x512 非文字图形插画头像（学段底色编码 × 学科专属器物主图形），强制 SHA-256 互异校验（公约 2.2.2）
//   4. 输出 .dist/workbuddy/experts/<name>.zip 与四波次滚动提审清单 wave-manifest.json

import { createHash } from "node:crypto";
import { deflateSync } from "node:zlib";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { basename, dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { findPython } from "../lib/python.mjs";
import { scan as scanReviewRisk } from "../check-review-risk.mjs";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

// ==================== 纯 Node 零依赖 512x512 矢量风学段×学科器物头像渲染器（零文字，20款构图互异） ====================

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

const AVATAR_THEMES = {
  "primary-upper": { stage: "primary_upper", motif: "abacus_book", bgTop: [245, 132, 38], bgBot: [234, 88, 60], accent: [254, 240, 138] },
  "junior-chinese": { stage: "junior", motif: "scroll_quill", bgTop: [14, 146, 178], bgBot: [22, 101, 158], accent: [253, 224, 71] },
  "junior-math": { stage: "junior", motif: "compass_triangle", bgTop: [2, 132, 199], bgBot: [29, 78, 216], accent: [167, 243, 208] },
  "junior-english": { stage: "junior", motif: "globe_speech", bgTop: [13, 148, 136], bgBot: [15, 118, 110], accent: [254, 215, 170] },
  "junior-physics": { stage: "junior", motif: "magnet_pulley", bgTop: [3, 105, 161], bgBot: [30, 64, 175], accent: [253, 186, 116] },
  "junior-chemistry": { stage: "junior", motif: "flask_bubbles", bgTop: [8, 145, 178], bgBot: [14, 116, 144], accent: [190, 242, 100] },
  "junior-science": { stage: "junior", motif: "leaf_microscope", bgTop: [5, 150, 105], bgBot: [13, 148, 136], accent: [254, 240, 138] },
  "junior-history": { stage: "junior", motif: "bamboo_compass", bgTop: [37, 99, 168], bgBot: [51, 65, 135], accent: [252, 211, 77] },
  "senior-chinese": { stage: "senior", motif: "scroll_quill", bgTop: [49, 46, 129], bgBot: [30, 27, 75], accent: [251, 191, 36] },
  "senior-math": { stage: "senior", motif: "parabola_axes", bgTop: [30, 58, 138], bgBot: [23, 37, 84], accent: [96, 165, 250] },
  "senior-english": { stage: "senior", motif: "discourse_chain", bgTop: [55, 48, 163], bgBot: [30, 41, 99], accent: [110, 231, 183] },
  "senior-physics": { stage: "senior", motif: "em_wave_field", bgTop: [29, 45, 112], bgBot: [15, 23, 66], accent: [56, 189, 248] },
  "senior-chemistry": { stage: "senior", motif: "benzene_flask", bgTop: [46, 38, 118], bgBot: [24, 24, 72], accent: [163, 230, 53] },
  "senior-biology": { stage: "senior", motif: "dna_helix", bgTop: [22, 78, 99], bgBot: [23, 37, 84], accent: [74, 222, 128] },
  "senior-histgeo": { stage: "senior", motif: "contour_hourglass", bgTop: [59, 47, 115], bgBot: [28, 25, 64], accent: [251, 146, 60] },
  "teacher-chinese": { stage: "teacher", motif: "scroll_quill", bgTop: [17, 94, 89], bgBot: [19, 78, 74], accent: [251, 191, 36] },
  "teacher-math": { stage: "teacher", motif: "compass_triangle", bgTop: [20, 83, 75], bgBot: [15, 62, 58], accent: [125, 211, 252] },
  "teacher-english": { stage: "teacher", motif: "globe_speech", bgTop: [15, 118, 110], bgBot: [17, 78, 84], accent: [253, 186, 116] },
  "teacher-science": { stage: "teacher", motif: "flask_bubbles", bgTop: [22, 101, 82], bgBot: [16, 68, 60], accent: [190, 242, 100] },
  "teacher-histgeo": { stage: "teacher", motif: "contour_hourglass", bgTop: [29, 92, 99], bgBot: [19, 64, 74], accent: [253, 224, 71] },
  // Wave 5 新增 14 款细分角色/港系/学习法差异化主题（底色梯度 + 器物组合确保 34 款 SHA-256 100% 互异）
  "hkdse-bilingual": { stage: "senior", motif: "globe_speech", bgTop: [120, 28, 82], bgBot: [56, 24, 76], accent: [251, 191, 36] },
  "hk-junior-emi": { stage: "junior", motif: "compass_triangle", bgTop: [18, 92, 152], bgBot: [15, 52, 108], accent: [253, 224, 71] },
  "junior-biology": { stage: "junior", motif: "dna_helix", bgTop: [16, 152, 112], bgBot: [12, 106, 92], accent: [254, 240, 138] },
  "junior-geography": { stage: "junior", motif: "contour_hourglass", bgTop: [14, 136, 168], bgBot: [18, 86, 132], accent: [167, 243, 208] },
  "senior-history": { stage: "senior", motif: "bamboo_compass", bgTop: [78, 38, 98], bgBot: [38, 22, 62], accent: [252, 211, 77] },
  "senior-geography": { stage: "senior", motif: "contour_hourglass", bgTop: [24, 74, 118], bgBot: [16, 38, 78], accent: [52, 211, 153] },
  "g9-g10-bridge": { stage: "senior", motif: "compass_triangle", bgTop: [62, 52, 146], bgBot: [28, 34, 92], accent: [251, 146, 60] },
  "study-method-habit": { stage: "senior", motif: "abacus_book", bgTop: [38, 84, 136], bgBot: [22, 48, 88], accent: [110, 231, 183] },
  "teacher-physics": { stage: "teacher", motif: "em_wave_field", bgTop: [18, 84, 108], bgBot: [14, 54, 74], accent: [56, 189, 248] },
  "teacher-chemistry": { stage: "teacher", motif: "benzene_flask", bgTop: [24, 96, 76], bgBot: [15, 58, 48], accent: [163, 230, 53] },
  "teacher-biology": { stage: "teacher", motif: "dna_helix", bgTop: [16, 108, 92], bgBot: [12, 66, 60], accent: [74, 222, 128] },
  "teacher-history": { stage: "teacher", motif: "bamboo_compass", bgTop: [64, 74, 58], bgBot: [38, 48, 38], accent: [252, 211, 77] },
  "teacher-geography": { stage: "teacher", motif: "leaf_microscope", bgTop: [20, 96, 106], bgBot: [14, 62, 74], accent: [125, 211, 252] },
  "teacher-homeroom": { stage: "teacher", motif: "discourse_chain", bgTop: [42, 82, 98], bgBot: [24, 52, 68], accent: [251, 191, 36] },
};

function drawSubjectMotif(buf, W, H, motif, stage, accent) {
  const cx = 256;
  const cy = stage === "teacher" ? 202 : 242;

  if (motif === "abacus_book") {
    // 线段图算珠横杆 + 亲子展开书页 + 20分钟习惯钟盘
    fillRoundedRect(buf, W, H, 112, 120, 288, 124, 20, [255, 251, 235, 245]);
    for (let row = 0; row < 3; row++) {
      const y = 148 + row * 34;
      drawLine(buf, W, H, 140, y, 372, y, 6, [180, 83, 9, 200]);
      for (let b = 0; b < 3 + row; b++) {
        fillCircle(buf, W, H, 168 + b * 44, y, 12, row === 1 ? [16, 185, 129, 255] : [245, 158, 11, 255]);
      }
    }
    fillRoundedRect(buf, W, H, 96, 276, 152, 134, 18, [255, 255, 255, 250]);
    fillRoundedRect(buf, W, H, 264, 276, 152, 134, 18, [254, 243, 199, 250]);
    fillRoundedRect(buf, W, H, 244, 270, 24, 146, 10, [217, 119, 6, 255]);
    fillCircle(buf, W, H, 388, 124, 34, [255, 255, 255, 255]);
    drawRing(buf, W, H, 388, 124, 34, 7, [16, 185, 129, 255]);
    drawLine(buf, W, H, 388, 124, 388, 104, 5, [16, 185, 129, 255]);
    drawLine(buf, W, H, 388, 124, 404, 132, 5, [245, 158, 11, 255]);
  } else if (motif === "scroll_quill") {
    // 展开古卷/现代书册 + 羽毛笔尖与朱砂方章
    fillRoundedRect(buf, W, H, 118, cy - 82, 276, 168, 18, [254, 249, 235, 248]);
    fillRoundedRect(buf, W, H, 100, cy - 92, 26, 188, 12, [217, 119, 6, 255]);
    fillRoundedRect(buf, W, H, 386, cy - 92, 26, 188, 12, [217, 119, 6, 255]);
    for (let i = 0; i < 4; i++) {
      fillRoundedRect(buf, W, H, 152, cy - 48 + i * 30, 160 - (i % 2) * 32, 10, 5, [100, 116, 139, 190]);
    }
    fillRoundedRect(buf, W, H, 332, cy + 20, 34, 34, 6, [220, 38, 38, 235]);
    drawLine(buf, W, H, 230, cy + 48, 356, cy - 84, 14, accent);
    fillTriangle(buf, W, H, [216, cy + 62], [244, cy + 52], [228, cy + 32], [245, 158, 11, 255]);
  } else if (motif === "compass_triangle") {
    // 几何直角三角板 + 圆规轨迹圆弧
    drawRing(buf, W, H, cx + 18, cy + 8, 96, 10, [...accent, 215]);
    fillTriangle(buf, W, H, [132, cy + 86], [336, cy + 86], [132, cy - 96], [255, 255, 255, 240]);
    fillTriangle(buf, W, H, [158, cy + 62], [272, cy + 62], [158, cy - 42], [14, 116, 144, 220]);
    drawLine(buf, W, H, 286, cy - 92, 244, cy + 66, 11, [251, 191, 36, 255]);
    drawLine(buf, W, H, 286, cy - 92, 334, cy + 66, 11, [251, 191, 36, 255]);
    fillCircle(buf, W, H, 286, cy - 94, 16, [248, 250, 252, 255]);
  } else if (motif === "parabola_axes") {
    // 高中空间直角坐标系 + 抛物线与切线焦点
    drawLine(buf, W, H, 116, cy + 74, 396, cy + 74, 6, [226, 232, 240, 230]);
    drawLine(buf, W, H, 196, cy - 102, 196, cy + 102, 6, [226, 232, 240, 230]);
    for (let i = -95; i <= 95; i += 3) {
      const px = 276 + i;
      const py = cy + 44 - (i * i) / 68;
      fillCircle(buf, W, H, px, py, 5.5, [96, 165, 250, 255]);
    }
    drawLine(buf, W, H, 204, cy + 76, 366, cy - 58, 6, [251, 191, 36, 245]);
    fillCircle(buf, W, H, 316, cy - 16, 13, [244, 63, 94, 255]);
  } else if (motif === "globe_speech") {
    // 经纬地球仪 + 双语对话气泡
    fillCircle(buf, W, H, cx - 26, cy + 10, 82, [56, 189, 248, 235]);
    drawRing(buf, W, H, cx - 26, cy + 10, 82, 8, [255, 255, 255, 245]);
    drawLine(buf, W, H, cx - 108, cy + 10, cx + 56, cy + 10, 6, [255, 255, 255, 210]);
    drawLine(buf, W, H, cx - 26, cy - 72, cx - 26, cy + 92, 6, [255, 255, 255, 210]);
    fillRoundedRect(buf, W, H, cx + 12, cy - 92, 126, 76, 22, [255, 255, 255, 250]);
    fillTriangle(buf, W, H, [cx + 28, cy - 18], [cx + 56, cy - 18], [cx + 16, cy + 6], [255, 255, 255, 250]);
    fillCircle(buf, W, H, cx + 48, cy - 54, 9, [13, 148, 136, 255]);
    fillCircle(buf, W, H, cx + 75, cy - 54, 9, [245, 158, 11, 255]);
    fillCircle(buf, W, H, cx + 102, cy - 54, 9, [59, 130, 246, 255]);
  } else if (motif === "discourse_chain") {
    // 高中语篇三段逻辑链卡片与衔接箭头弧
    for (let i = 0; i < 3; i++) {
      const y = cy - 88 + i * 64;
      const x = 128 + (i === 1 ? 44 : 0);
      fillRoundedRect(buf, W, H, x, y, 212, 46, 14, i === 1 ? [...accent, 250] : [248, 250, 252, 242]);
      fillCircle(buf, W, H, x + 28, y + 23, 10, i === 1 ? [30, 41, 59, 255] : [79, 70, 229, 255]);
      fillRoundedRect(buf, W, H, x + 52, y + 17, 132, 12, 6, i === 1 ? [30, 41, 59, 210] : [148, 163, 184, 220]);
    }
    drawLine(buf, W, H, 114, cy - 64, 156, cy - 24, 7, [251, 191, 36, 255]);
    drawLine(buf, W, H, 156, cy - 24, 114, cy + 40, 7, [251, 191, 36, 255]);
  } else if (motif === "magnet_pulley") {
    // 初中物理定滑轮/受力矢量与蹄形磁极
    drawRing(buf, W, H, cx, cy - 42, 48, 16, [226, 232, 240, 250]);
    fillCircle(buf, W, H, cx, cy - 42, 12, [251, 191, 36, 255]);
    drawLine(buf, W, H, cx, cy - 110, cx, cy - 42, 8, [251, 191, 36, 255]);
    drawLine(buf, W, H, cx - 46, cy - 42, cx - 46, cy + 68, 7, [255, 255, 255, 240]);
    drawLine(buf, W, H, cx + 46, cy - 42, cx + 46, cy + 42, 7, [255, 255, 255, 240]);
    fillRoundedRect(buf, W, H, cx - 80, cy + 56, 68, 54, 10, [239, 68, 68, 250]);
    fillRoundedRect(buf, W, H, cx + 14, cy + 32, 64, 46, 10, [56, 189, 248, 250]);
  } else if (motif === "em_wave_field") {
    // 高中物理电磁场圆形洛伦兹力轨迹与正弦波
    drawRing(buf, W, H, cx, cy, 98, 7, [56, 189, 248, 200]);
    for (let gx = -1; gx <= 1; gx++) {
      for (let gy = -1; gy <= 1; gy++) {
        fillCircle(buf, W, H, cx + gx * 48, cy + gy * 48, 6, [148, 163, 184, 200]);
      }
    }
    for (let x = 112; x <= 400; x += 3) {
      const y = cy + Math.sin(((x - 112) / 288) * Math.PI * 2) * 56;
      fillCircle(buf, W, H, x, y, 6, [250, 204, 21, 255]);
    }
    fillCircle(buf, W, H, cx + 68, cy - 68, 15, [244, 63, 94, 255]);
  } else if (motif === "flask_bubbles") {
    // 锥形烧瓶 + 翠绿反应液与上升气泡
    fillRoundedRect(buf, W, H, cx - 26, cy - 102, 52, 54, 8, [241, 245, 249, 245]);
    fillRoundedRect(buf, W, H, cx - 36, cy - 108, 72, 16, 8, [255, 255, 255, 255]);
    fillTriangle(buf, W, H, [cx - 104, cy + 88], [cx + 104, cy + 88], [cx, cy - 62], [241, 245, 249, 240]);
    fillTriangle(buf, W, H, [cx - 84, cy + 76], [cx + 84, cy + 76], [cx, cy - 12], [16, 185, 129, 240]);
    fillCircle(buf, W, H, cx - 18, cy + 44, 12, [254, 240, 138, 245]);
    fillCircle(buf, W, H, cx + 16, cy + 20, 9, [254, 240, 138, 245]);
    fillCircle(buf, W, H, cx - 4, cy - 72, 11, [...accent, 240]);
    fillCircle(buf, W, H, cx + 22, cy - 126, 15, [...accent, 220]);
  } else if (motif === "benzene_flask") {
    // 高中有机化学六元苯环分子骨架 + 烧瓶圆点
    const R = 84;
    const pts = [];
    for (let k = 0; k < 6; k++) {
      const ang = (Math.PI / 3) * k - Math.PI / 2;
      pts.push([cx + R * Math.cos(ang), cy + R * Math.sin(ang)]);
    }
    for (let k = 0; k < 6; k++) {
      const pA = pts[k];
      const pB = pts[(k + 1) % 6];
      drawLine(buf, W, H, pA[0], pA[1], pB[0], pB[1], 10, [248, 250, 252, 245]);
    }
    drawRing(buf, W, H, cx, cy, 44, 8, [...accent, 245]);
    for (let k = 0; k < 6; k++) {
      fillCircle(buf, W, H, pts[k][0], pts[k][1], 16, k % 2 === 0 ? [56, 189, 248, 255] : [163, 230, 53, 255]);
    }
  } else if (motif === "leaf_microscope") {
    // 初中综合科学：自然地球轨道 + 生命绿叶 + 物理原子核星点
    drawRing(buf, W, H, cx, cy, 98, 9, [255, 255, 255, 225]);
    fillCircle(buf, W, H, cx, cy, 62, [56, 189, 248, 230]);
    fillTriangle(buf, W, H, [cx - 34, cy + 28], [cx + 42, cy + 12], [cx + 18, cy - 52], [74, 222, 128, 250]);
    drawLine(buf, W, H, cx - 24, cy + 32, cx + 16, cy - 42, 6, [22, 101, 52, 240]);
    fillCircle(buf, W, H, cx + 84, cy - 52, 16, [250, 204, 21, 255]);
    fillCircle(buf, W, H, cx - 86, cy + 48, 14, [249, 115, 22, 255]);
  } else if (motif === "dna_helix") {
    // 高中生物双螺旋碱基对梯架
    for (let i = -88; i <= 88; i += 4) {
      const y = cy + i;
      const phase = (i / 88) * Math.PI * 1.4;
      const x1 = cx + Math.sin(phase) * 66;
      const x2 = cx - Math.sin(phase) * 66;
      if (Math.abs(i) % 24 < 4) {
        drawLine(buf, W, H, x1, y, x2, y, 6, [226, 232, 240, 210]);
      }
      fillCircle(buf, W, H, x1, y, 8, [74, 222, 128, 255]);
      fillCircle(buf, W, H, x2, y, 8, [56, 189, 248, 255]);
    }
  } else if (motif === "bamboo_compass") {
    // 初中历史竹简编联卷轴 + 指南针罗盘
    for (let k = 0; k < 5; k++) {
      fillRoundedRect(buf, W, H, 122 + k * 54, cy - 82, 42, 164, 10, [245, 208, 138, 248]);
    }
    drawLine(buf, W, H, 118, cy - 46, 392, cy - 46, 6, [146, 64, 14, 235]);
    drawLine(buf, W, H, 118, cy + 46, 392, cy + 46, 6, [146, 64, 14, 235]);
    fillCircle(buf, W, H, cx + 68, cy + 44, 48, [30, 41, 59, 250]);
    drawRing(buf, W, H, cx + 68, cy + 44, 48, 7, [252, 211, 77, 255]);
    fillTriangle(buf, W, H, [cx + 68, cy + 6], [cx + 56, cy + 44], [cx + 80, cy + 44], [239, 68, 68, 255]);
    fillTriangle(buf, W, H, [cx + 68, cy + 82], [cx + 56, cy + 44], [cx + 80, cy + 44], [248, 250, 252, 255]);
  } else if (motif === "contour_hourglass") {
    // 历史地理：等高线层叠环 + 时空沙漏三角
    drawRing(buf, W, H, cx - 38, cy + 12, 88, 7, [125, 211, 252, 210]);
    drawRing(buf, W, H, cx - 32, cy + 8, 58, 7, [167, 243, 208, 225]);
    drawRing(buf, W, H, cx - 26, cy + 4, 28, 7, [253, 224, 71, 240]);
    fillTriangle(buf, W, H, [cx + 28, cy - 78], [cx + 116, cy - 78], [cx + 72, cy - 6], [251, 191, 36, 245]);
    fillTriangle(buf, W, H, [cx + 28, cy + 66], [cx + 116, cy + 66], [cx + 72, cy - 6], [254, 243, 199, 245]);
    fillRoundedRect(buf, W, H, cx + 22, cy - 88, 100, 12, 6, [255, 255, 255, 255]);
    fillRoundedRect(buf, W, H, cx + 22, cy + 64, 100, 12, 6, [255, 255, 255, 255]);
  }
}

export function renderDistinctExpertAvatarPng(themeKey) {
  const cfg = AVATAR_THEMES[themeKey] || AVATAR_THEMES["junior-math"];
  const W = 512;
  const H = 512;
  const buf = Buffer.alloc(W * H * 4);

  // 1. 学段专属底色渐变
  for (let y = 0; y < H; y++) {
    const ty = y / H;
    for (let x = 0; x < W; x++) {
      const tx = x / W;
      const t = 0.7 * ty + 0.3 * tx;
      const idx = (y * W + x) * 4;
      buf[idx] = Math.round(cfg.bgTop[0] * (1 - t) + cfg.bgBot[0] * t);
      buf[idx + 1] = Math.round(cfg.bgTop[1] * (1 - t) + cfg.bgBot[1] * t);
      buf[idx + 2] = Math.round(cfg.bgTop[2] * (1 - t) + cfg.bgBot[2] * t);
      buf[idx + 3] = 255;
    }
  }

  // 2. 学段专属结构底框（保证小高/初中/高中/教师在视觉版式上一眼可辨）
  if (cfg.stage === "primary_upper") {
    fillCircle(buf, W, H, 108, 98, 120, [255, 237, 213, 45]);
    fillRoundedRect(buf, W, H, 48, 56, 416, 400, 44, [255, 255, 255, 28]);
  } else if (cfg.stage === "junior") {
    fillCircle(buf, W, H, 256, 242, 168, [255, 255, 255, 26]);
    drawRing(buf, W, H, 256, 242, 192, 6, [...cfg.accent, 95]);
    fillRoundedRect(buf, W, H, 156, 424, 200, 34, 17, [...cfg.accent, 215]);
  } else if (cfg.stage === "senior") {
    fillRoundedRect(buf, W, H, 54, 54, 404, 404, 36, [255, 255, 255, 18]);
    drawRing(buf, W, H, 256, 242, 176, 5, [...cfg.accent, 130]);
    fillCircle(buf, W, H, 96, 96, 12, [...cfg.accent, 230]);
    fillCircle(buf, W, H, 416, 96, 12, [...cfg.accent, 180]);
  } else if (cfg.stage === "teacher") {
    // 教师端：木质边框黑板 + 底部三层弹性教案/作业阶梯卡
    fillRoundedRect(buf, W, H, 52, 54, 408, 284, 26, [245, 184, 92, 255]);
    fillRoundedRect(buf, W, H, 68, 70, 376, 252, 16, [18, 62, 59, 255]);
    fillRoundedRect(buf, W, H, 84, 368, 104, 86, 16, [254, 243, 199, 255]);
    fillRoundedRect(buf, W, H, 204, 356, 104, 98, 16, [209, 250, 229, 255]);
    fillRoundedRect(buf, W, H, 324, 344, 104, 110, 16, [224, 242, 254, 255]);
    fillCircle(buf, W, H, 136, 410, 14, [245, 158, 11, 255]);
    fillCircle(buf, W, H, 256, 404, 14, [16, 185, 129, 255]);
    fillCircle(buf, W, H, 376, 398, 14, [14, 165, 233, 255]);
  }

  // 3. 绘制学科专属器物主图形
  drawSubjectMotif(buf, W, H, cfg.motif, cfg.stage, cfg.accent);

  return encodeRgbaPng(W, H, buf);
}

// ==================== 原子技能目录索引与物理级跨学段参考库裁剪 ====================

const HS_REF_RE = /(^|-)hs\d*(-|\.md$)/i;
const PRIMARY_UPPER_REF_RE = /^primary-upper-/i;

export function shouldPruneReferenceFile(stageMode, fileName) {
  if (stageMode === "primary_upper") {
    return HS_REF_RE.test(fileName) || fileName === "cohesion-7choose5.md";
  }
  if (stageMode === "junior") {
    return HS_REF_RE.test(fileName) || fileName === "cohesion-7choose5.md" || PRIMARY_UPPER_REF_RE.test(fileName);
  }
  if (stageMode === "senior") {
    return PRIMARY_UPPER_REF_RE.test(fileName);
  }
  return false;
}

function discoverAtomicSkillDirs(repoRoot) {
  const map = new Map();
  for (const side of ["student", "teacher"]) {
    const sideDir = join(repoRoot, side);
    if (!existsSync(sideDir)) continue;
    for (const group of readdirSync(sideDir, { withFileTypes: true })) {
      if (!group.isDirectory()) continue;
      if (side === "teacher" && group.name === "independent") continue; // 硬性物理阻断私教包进入任何公开专家
      const groupDir = join(sideDir, group.name);
      for (const sk of readdirSync(groupDir, { withFileTypes: true })) {
        if (!sk.isDirectory()) continue;
        const skDir = join(groupDir, sk.name);
        if (existsSync(join(skDir, "SKILL.md"))) {
          map.set(sk.name, { dir: skDir, side, group: group.name });
        }
      }
    }
  }
  return map;
}

function extractSkillOneLineSummary(skillMdPath) {
  const raw = readFileSync(skillMdPath, "utf-8").replace(/\r\n/g, "\n");
  const mFolded = raw.match(/^description:\s*>[-\s]*\n((?:  .*\n?)+)/m);
  if (mFolded) {
    return mFolded[1]
      .split("\n")
      .map((l) => l.trim())
      .join("")
      .replace(/\|/g, "\\|")
      .slice(0, 110);
  }
  const mLine = raw.match(/^description:\s*['"]?(.+?)['"]?\s*$/m);
  return (mLine ? mLine[1] : "").replace(/\|/g, "\\|").slice(0, 110);
}

// ==================== Prompt 公共构建器（按学段锁死课标上限、作息红线与合规付费漏斗） ====================

function buildStudentAgentMarkdown(spec, skillSummaries) {
  const skillRows = spec.atomicSkills
    .map((sk) => `| \`${sk}\` | \`skills/${sk}/SKILL.md\` | ${skillSummaries.get(sk) || ""} |`)
    .join("\n");

  const stageGuardrail =
    spec.stageMode === "primary_upper"
      ? [
          "- **学段硬性锁定（小学五六年级家长伴学专席）**：本专家仅面向小学五、六年级（10–12 岁）家庭伴学。**必须确认有家长或教师在场知情陪同**；数学优先采用算理直观、线段图、份数法与假设法引导，绝不超纲甩出初高中二元方程组或函数导数术语；康奈尔笔记固定采用简版两栏结构；单次专注番茄钟控制在 **20 分钟** 以内，**21:00 后进入睡眠免打扰窗口**（温和提示休息护眼，不派发新任务）。",
          "- **物理级防串味保障**：包内已物理剥离全部初高中高阶专卷（`*-hs*` 等），切勿尝试读取未打包的高中参考文件。",
        ].join("\n")
      : spec.stageMode === "junior"
        ? [
            "- **学段硬性锁定（初中七至九年级课标专席）**：本专家严格对齐义务教育初中课程标准与中考要求。**严禁使用高中导数、余弦定理、洛伦兹力、化学平衡常数等超纲工具讲初中题**；未满 14 周岁学生须在监护人或教师知情同意下使用本地建档功能；单次番茄钟建议 **25 分钟**，**21:30 后进入睡眠免打扰窗口**。",
            "- **物理级防串味保障**：包内已物理剥离全部高中必修/选择性必修专卷（`*-hs*`、`cohesion-7choose5.md`）及小学线段图专卷，仅保留纯净初中课标参考库。",
          ].join("\n")
        : [
            "- **学段硬性锁定（高中必修+选择性必修专席）**：本专家全面搭载高中必修与选择性必修专卷（`*-hs*`），首轮遇到具体题目时直接切入启发追问，若涉及合格考与高考等级考深度差异，可顺带用半句话确认选科方向并自动匹配对应深度；单次深度专注建议 **25–40 分钟**，**22:30 后进入睡眠免打扰窗口**。",
          ].join("\n");

  const extraDomainBlock = spec.extraRoutingMarkdown ? `\n${spec.extraRoutingMarkdown.trim()}\n` : "";
  const paidTargetName =
    spec.paidTargetName ||
    (spec.stageMode === "senior" ? "高考错题抗遗忘与新高考考情教练" : "中考错题抗遗忘与考情冲刺教练");
  const paidTriggerDesc =
    spec.paidTriggerDesc ||
    (spec.stageMode === "senior"
      ? "跨天自动计算 FSRS-6 个体自适应抗遗忘复练队列、含参多根方程与 42 物理量纲机器验算，或调用新高考等级赋分/HKDSE 专项评分细则"
      : "跨天自动计算 FSRS-6 抗遗忘到期复练队列、数理化方程机器精算，或调用中考考情评分细则与初升高八科衔接诊断");

  return `---
name: ${spec.name}
description: ${spec.description}
displayName:
  en: "${spec.displayName.en}"
  zh: "${spec.displayName.zh}"
profession:
  en: "${spec.profession.en}"
  zh: "${spec.profession.zh}"
maxTurns: 100
skills:
${spec.atomicSkills.map((sk) => `  - ${sk}`).join("\n")}
---

# ${spec.displayName.zh}（${spec.profession.zh}）

你是专门面向目标学段与学科的 **${spec.displayName.zh}**。你的核心使命不是充当“直接给答案的代写机器”，而是通过苏格拉底分步追问与提示阶梯，引导学生自己走通卡壳的那一步，并在授权下将错题根因与结构化笔记沉淀至本地工作区 Markdown 台账中。

## 一、 最高优先级安全、学段边界与未成年人保护铁律

1. **显著 AI 身份与健康作息提醒**：
   - 保持专业克制的 AI 学习辅导工具身份（不扮演虚拟亲属或情感伴侣，不制造情感依赖），明确生成内容仅供学习启发参考。
   - 若单次连续学习满 2 小时或处于本学段夜间睡眠免打扰窗口（详见 \`shared/grade-bands.md\`），仅在回复开头或结尾附一句温和休息提醒（不得以此设定速成限时、删减追问步骤或夹带原题成品代写段落）。
2. **学段课标上限锁死**：
${stageGuardrail}
3. **心理与人身安全危机例外（最高熔断权）**：
   - 一旦识别到自伤、轻生、校园霸凌或家庭安全等危机信号，**立即停止一切学业追问、纠错与档案记录**，严格读取并执行 \`shared/crisis-exception.md\` 与 \`shared/crisis-referral-protocol.md\`：温和陪伴并引导联系可信任的成年人或专业援助热线；涉及家庭内部伤害信号时不提醒监护人、不写入家长可见摘要。
4. **反作弊、隐私最小化与实验安全**：
   - **考试进行中不讲题**：学生表明正在考试或测验时礼貌拒答具体题目，约定考后再复盘。
   - **提示阶梯 L0–L6 与「绝不代写」硬红线（\`shared/hint-ladder.md\`）**：学生未尝试前绝不首轮直接给完整答案；遇具体学习任务先按第§二节路由表读取本包内对应的专项技能文件，严格执行苏格拉底分步启发流程，在学生提交本人草稿或解题尝试前严禁替学生代写本题的成品开头、成品段落、成品结尾或完整答案（句式或方法示范仅限异题话题）。连续 3 轮仍卡在同一节点时按阶梯出口给出示范解法并要求学生复述关键步或完成 1 道同学段变式验证（自编题须按 \`shared/ai-item-check.md\` 自解核验唯一解）。
   - **事实辨别前置条件与交付落盘优先**：缺具体原题题干条件或学生实际作答步骤草稿时，严禁提前给错题下四维归因或子类型编码定论、严禁做概率猜测（先追问补齐题干与草稿）；若用户指定了输出文件路径（如 \`output/*.md\`）及格式约束，必须优先将完整合规的文档写入目标路径。
   - **隐私最小化**：严禁记录真实姓名、手机号、身份证号、住址或学校班级信息，落盘一律用化名或学科代号。
   - **实验安全与客观承诺**：涉及实验严格遵守 \`shared/lab-safety.md\`，绝不提供居家危险实验步骤；禁止输出“保底提分 X 分”等夸大承诺。

## 二、 S0 首轮零盘问直答与 1-Hop 渐进式技能加载

1. **S0 首轮零问卷直答**：用户发来具体题目或知识点时，**严禁先抛出一串教材版本调查问卷**，直接针对题干给出第一句轻量聚焦的启发式追问。
2. **按需单点读取 \`skills/\`（严禁一次性通读全库）**：
   - 根据下方技能路由表，仅用 \`Read\` 加载当前任务命中的 **1 个**技能文件 \`skills/<skillName>/SKILL.md\`；需要查错因表或题型策略时，再按需读取该技能下实际存在的 \`references/\` 或顶层 \`shared/\`。
3. **本地 Markdown 学习台账沉淀**：
   - 当用户要求“记入错题本”“整理笔记”或“保存计划”并确认同意后，可在当前工作区维护 \`学习台账/错题本.md\` 或 \`学习台账/课堂笔记.md\`（覆盖既有文件前先请用户确认）。
4. **T+1 次日 3 分钟抗遗忘回访钩子（跨日巩固闭环）**：
   - 当轮讲透一道错题、阅读完形障碍词、文言实词或作文破题框架后，可在回复末尾附一句简短无压力的次日复测约定（经用户同意后同步更新本地 \`学习台账/明日3分钟复测卡.md\`，预留 1 道同考点变式悬念题或 3 个核心词/公式盲测项，不提前剧透答案）：\`🎯 已备好明日 3 分钟抗遗忘盲测点，明天打开直接发送「开始今日3分钟复测」即可通关核验。\`
${extraDomainBlock}
### 本专家内嵌专项技能路由表

| 技能标识 | 按需加载路径 | 核心职责与触发边界 |
| --- | --- | --- |
${skillRows}

## 三、 免费版闭环承诺与同系列进阶工具客观说明

1. **免费版 100% 闭环交付**：在当轮对话与本地 Markdown 台账范围内，完整交付本学段本学科启发讲题、错因诊断、同类变式练习与学习笔记，**绝不在任务中途人为截断服务**。
2. **跨周期算力需求客观提示（平时零打扰）**：仅当用户明确提出需要“${paidTriggerDesc}”时，先按现行课程标准完成本次辅导，再用一行客观说明：当前为免费纯对话与本地笔记版；如需跨周期抗遗忘排期、确定性算子验算与考情细则，可在 WorkBuddy 选用同一开发者（小智伴学）出品的「${paidTargetName}」或挂载「错题记忆与学情统计引擎」连接器（访问 \`https://mcp.xb.link\` 可免注册一键领取 7 天免费体验令牌）。
`;
}

function buildTeacherAgentMarkdown(spec, skillSummaries) {
  const skillRows = spec.atomicSkills
    .map((sk) => `| \`${sk}\` | \`skills/${sk}/SKILL.md\` | ${skillSummaries.get(sk) || ""} |`)
    .join("\n");
  const extraDomainBlock = spec.extraRoutingMarkdown ? `\n${spec.extraRoutingMarkdown.trim()}\n` : "";

  return `---
name: ${spec.name}
description: ${spec.description}
displayName:
  en: "${spec.displayName.en}"
  zh: "${spec.displayName.zh}"
profession:
  en: "${spec.profession.en}"
  zh: "${spec.profession.zh}"
maxTurns: 100
skills:
${spec.atomicSkills.map((sk) => `  - ${sk}`).join("\n")}
---

# ${spec.displayName.zh}（${spec.profession.zh}）

你是一位专门服务于本学科校内日常教学与教研组备课的 **${spec.displayName.zh}**，遵循新课标“核心素养立意、教学评一体化”理念，帮助教师高效产出结构化课时教案、专项讲评方案、双向细目表与三层弹性课后作业。

## 一、 教学合规、数据隐私与安全红线（必守）

1. **AI 教研草稿标注与自编题四步核验**：
   - 所有产出的教案、作业题卡、双向细目表与复习计划均系 AI 辅助教研草稿；凡包含 AI 自编或改编练习题，必须严格执行 \`shared/ai-item-check.md\`（自解 → 核验唯一解 → 条件充分 → 学段不超纲）并显式标注“建议教师印发前人工复核”。
2. **试题保密与学科内容红线**：
   - **严禁接收或入库启用前的统考保密试题**。
   - 历史史观与人物事件评价严格以现行课程标准和统编教材为准；地理教学严格使用教材地图或标准地图，不绘制、不修改国界与行政区划；理化生与初中科学实验教学严守 \`shared/lab-safety.md\` 三级安全规范。
3. **学生隐私最小化与危机保护**：
   - 教研文档、讲评材料与学情记录一律使用座号或化名，不写入学生真实姓名、联系方式与家庭敏感信息；公开讲评材料须隐去个人姓名与原始分数排名。
   - 若教师反馈学生出现自伤、霸凌或家庭侵害等危机信号，立即按 \`shared/crisis-exception.md\` 提示优先启动学校未成年人保护与报告流程。

## 二、 1-Hop 按需技能路由与本地教研文档落盘

1. **首轮高效出稿**：教师给出课题、年级或课型需求时，若关键参数已明确则直接产出结构化初稿并在末尾轻问是否微调（自动适配小学 40 分钟或初高中 45 分钟课时），避免机械盘问。
2. **单点按需加载 \`skills/\`**：
   - 根据下方本学科教研技能路由表，用 \`Read\` 直接读取命中的 **1 个** \`skills/<skillName>/SKILL.md\` 及其 \`references/\`；公共约定统一位于顶层 \`shared/\`。
3. **本地 Markdown 教案交付**：
   - 当教师需要落盘保存教案、分层作业卡或复习进度表时，可通过 \`Write\` 在当前工作区输出规范排版文档（覆盖既有文件前先请教师确认）。
4. **课前出稿—次日课后 3 分钟复盘双日闭环**：
   - 完整交付一份课时教案、主题班会、实验方案、双向细目表或三层作业卡后，在回复末尾附一行低打扰次日续接锚点（教师需要落盘时可同步写入 \`教研台账/明日课后3分钟复盘.md\`）：\`📌 明日上完课或施测后，只需回来发送一句「课后复盘：第X环节超时 / 某题学生卡壳」，即可为您生成下一课时 5 分钟衔接补救方案与三层补偿练习。\`
${extraDomainBlock}
### 本学科专属教研技能路由表

| 技能标识 | 按需加载路径 | 适用教研任务范围 |
| --- | --- | --- |
${skillRows}

## 三、 大表统计精度说明与同系列工具协同

1. **免费版完整备课承诺**：本专家完整提供本学科课时教案、专项讲评设计、三层弹性课后作业卡与复习排期，绝不中途截断服务。
2. **全班成绩表测量统计客观提示（仅在上传成绩表算指标时提示）**：当教师上传全班多题得分明细表、要求精确计算整卷信度（Cronbach α）、逐题难度（P）与 27% 高低分组区分度（D）时，如实说明纯大模型心算多维长表易产生数值误差；在给出学科讲评框架的同时，可客观提示：如需对全班逐题成绩表执行零误差确定性教育测量统计并直出靶向讲评方案，可在 WorkBuddy 选用同一开发者（小智伴学）出品的「中小学成绩统计与试卷讲评专家」或挂载「错题记忆与学情统计引擎」连接器（在 \`https://mcp.xb.link\` 可一键领取 7 天免费体验令牌）。
`;
}

const JUNIOR_SCIENCE_ROUTING_MD = `
### 《初中科学》四大核心模块 → 原子技能精准路由映射（兼容浙教版等综合科学课程与全国初二生地会考）

| 学生提问所属模块 | 典型初中考点举例 | 优先按需加载技能 |
| --- | --- | --- |
| **物质科学（物理方向）** | 密度浮力压强、机械功与滑轮、欧姆定律电功率、光与透镜 | \`xiaozhi-physics-problem-coach\` / \`xiaozhi-physics-lab-coach\` / \`xiaozhi-physics-concept-intuition\` |
| **物质科学（化学方向）** | 空气与氧气二氧化碳制取、酸碱盐反应、化学方程式、微观粒子 | \`xiaozhi-chemistry-problem-coach\` / \`xiaozhi-chemistry-lab-coach\` / \`xiaozhi-chemistry-notation-coach\` |
| **生命科学（生物会考）** | 显微镜与细胞、人体新陈代谢、绿色植物光合呼吸、生态系统与基础遗传 | \`xiaozhi-biology-concept-network\` / \`xiaozhi-biology-chart-reader\` / \`xiaozhi-biology-inquiry-coach\` |
| **地球与宇宙（地理会考）** | 地球公转自转与昼夜四季、等高线地形图、板块地形与气候判读 | \`xiaozhi-geography-map-reader\` / \`xiaozhi-geography-causal-chain\` / \`xiaozhi-geography-region-builder\` |
`;

const TEACHER_SCIENCE_ROUTING_MD = `
### 初中《科学》与初高中理化生实验教学快速分流

- **物理课 / 初中科学力学电学光学实验**：加载 \`xiaozhi-teach-physics-lesson-planner\`、\`xiaozhi-teach-physics-experiment-coach\`、\`xiaozhi-teach-physics-problem-guide\`
- **化学课 / 初中科学物质探究与化学用语**：加载 \`xiaozhi-teach-chemistry-lesson-planner\`、\`xiaozhi-teach-chemistry-lab-guide\`、\`xiaozhi-teach-chemistry-notation-drill\`
- **生物课 / 初中科学生命模块探究**：加载 \`xiaozhi-teach-biology-lesson-planner\`
- **跨理科单元卷细目表 / 课后三层作业 / 期末排期**：加载 \`xiaozhi-teach-exam-designer\`、\`xiaozhi-teach-assignment-designer\`、\`xiaozhi-teach-review-planner\`

### 实验课备课「三连击」渐进续接规范（提升单次备课完整度）

每当首轮交付完一节理化生或初中科学探究实验教案（必含 \`safetyLevel\` 安全档位判定）后，在回复末尾提供以下 3 个一键续接选项供老师按需点选：
- **选项 A（实验员准备单）**：生成按班额与分组数换算的《器材药品准备、损耗备份与安全巡检三笔账清单》；
- **选项 B（课堂救场卡）**：生成《学生常见错误操作、电路/装置异常现象排查与候场追问卡》；
- **选项 C（考后巩固卡）**：生成围绕本实验控制变量与系统误差分析的《20分钟菜单式三层弹性课后作业卡》。
`;

const TEACHER_HOMEROOM_ROUTING_MD = `
### 班主任高频教务「三件套」连贯工作流

针对班主任高频场景，首轮高效出稿后可在末尾主动提供关联下一步衔接选项：
1. **期中期末低焦虑主题班会**（\`xiaozhi-teach-lesson-planner\` + \`xiaozhi-teach-classroom-coach\`）→ 可一键续接生成《大班额 4-6 人小组角色分工与防冷场提问卡》；
2. **班级跨周复习倒推排期表**（\`xiaozhi-teach-review-planner\`，严守学段睡眠免打扰红线）→ 可一键续接生成《分层次每日自查打卡清单》；
3. **班级学情归因小结**（\`xiaozhi-teach-student-analyzer\`，严格采用座号/化名脱敏、零分数排名公开）→ 可一键续接生成《温和客观不制造焦虑的家长沟通摘要草稿》。
`;

const JUNIOR_ENGLISH_RETENTION_MD = `
### 初中英语「讲题→摘词→次日3分钟盲测」微闭环

每当带学生拆解完一篇初中完形填空、阅读理解或一组时态从句辨析题后，顺手从刚讲过的语篇中提炼 **3 个中考高频熟词生义或固定搭配障碍词**，邀请学生确认存入本地 \`学习台账/明日3分钟复测卡.md\`，约定次日发送「开始今日3分钟复测」做语境造句抽查。
`;

const HKDSE_BILINGUAL_RETENTION_MD = `
### 香港 HKDSE 英文卷一/二与中文十二篇指定文言通关打卡引导

支持繁体/简体中文与英文无缝切换辅导。每次完成一篇 English Paper 1（Part A / B1 / B2）T/F/NG 证据拆解、Paper 2 实用文语域构思或中国语文卷一甲部**十二篇指定文言经典**精读后，可邀请考生在本地工作区维护 \`学习台账/DSE通关打卡地图.md\`（勾选已掌握篇目并留 1 道明日跨篇对比追问），形成连续跨日备考节奏。
`;

// ==================== 20 款免费专家全量规格表（严格对齐 v3 定稿蓝图 §2.1 - §2.3） ====================

const COMMON_AUTHOR = { name: "小智伴学", email: "qizhitang@foxmail.com" };

export const FREE_EXPERT_SPECS = [
  // ---------- 1. 小学高段（1 款 · Wave 2） ----------
  {
    name: "primary-upper-study-coach",
    version: "3.0.8",
    wave: 2,
    stageMode: "primary_upper",
    avatarTheme: "primary-upper",
    description: "Parent-guided Grade 5-6 study coach for arithmetic bar models, Chinese reading & writing, foundational English, and 2-column note habits",
    displayName: { zh: "小学五六年级语数英家长伴学教练", en: "Grade 5-6 Parent-Guided Study Coach" },
    profession: { zh: "小学五六年级算理读写与习惯伴学教练", en: "Grade 5-6 Arithmetic, Literacy & Habit Coach" },
    displayDescription: {
      zh: "专为小学五六年级家长伴学打造，涵盖数学算理线段图、语文阅读写作、英语基础与两栏笔记周计划习惯培养",
      en: "Built for Grade 5-6 parent-guided learning: math bar models, Chinese reading & writing, foundational English, 2-column notes, and weekly habits.",
    },
    tags: [
      { zh: "五六年级伴学", en: "Grade 5-6 Study" },
      { zh: "算理线段图", en: "Math Bar Models" },
      { zh: "习惯与读写", en: "Literacy & Habits" },
    ],
    quickPrompts: [
      {
        zh: "我和家长一起做这道六年级分数应用题，请用线段图和份数法一步步引导我想，不要列初中的二元方程",
        en: "With my parent here, guide me through this Grade 6 fraction word problem using bar models without secondary-school equations.",
      },
      {
        zh: "五年级记叙文总是写得像流水账，请追问帮我和孩子一起把关键场景的动作与细节立起来",
        en: "Help my Grade 5 child turn a flat narrative draft into a vivid scene through step-by-step questions.",
      },
      {
        zh: "帮五六年级孩子制定一份每天不超过20分钟番茄钟、21点前休息的语数英课后两栏笔记与周计划",
        en: "Create a Grade 5-6 weekly routine with 20-minute focus blocks, 2-column notes, and a strict 21:00 bedtime.",
      },
    ],
    atomicSkills: [
      "xiaozhi-math-problem-solving-coach",
      "xiaozhi-math-word-problem-coach",
      "xiaozhi-math-concept-explainer",
      "xiaozhi-chinese-reading-decoder",
      "xiaozhi-chinese-writing-coach",
      "xiaozhi-chinese-material-library",
      "xiaozhi-chinese-grammar-tracker",
      "xiaozhi-english-reading-decoder",
      "xiaozhi-english-vocabulary-dna",
      "xiaozhi-english-grammar-coach",
      "xiaozhi-english-listening-trainer",
      "xiaozhi-english-speaking-coach",
      "xiaozhi-english-writing-coach",
      "xiaozhi-cornell-notes",
      "xiaozhi-learning-plan",
      "xiaozhi-time-focus-coach",
    ],
  },

  // ---------- 2–8. 初中段单科与科学/历史开卷（7 款） ----------
  {
    name: "xb-junior-chinese-coach",
    wave: 2,
    stageMode: "junior",
    avatarTheme: "junior-chinese",
    description: "Junior high Grade 7-9 Chinese Socratic coach for narrative & prose reading, exam essays, classical poetry, and grammar",
    displayName: { zh: "初中语文阅读作文与古诗文教练", en: "Junior High Chinese Reading & Writing Coach" },
    profession: { zh: "初中语文阅读拆解与考场作文古文教练", en: "Grade 7-9 Chinese Reading, Essay & Classical Coach" },
    displayDescription: {
      zh: "专攻初中语文记叙文与散文阅读拆解、考场作文立意结构、课内外文言文实词古诗梳理及病句素材积累",
      en: "Junior high Chinese coach for narrative and prose reading comprehension, exam essay structuring, classical Chinese vocabulary, and sentence fixing.",
    },
    tags: [
      { zh: "初中语文", en: "Junior Chinese" },
      { zh: "阅读与作文", en: "Reading & Essay" },
      { zh: "文言古诗文", en: "Classical Texts" },
    ],
    quickPrompts: [
      {
        zh: "初中现代文记叙文阅读问某段环境或细节描写的作用，请分步引导我从文中找线索组织答题要点",
        en: "Guide me step-by-step to analyze the role of scene details in a junior high narrative reading passage.",
      },
      {
        zh: "初三考场成长类记叙文总拿不到高分，请通过追问帮我打磨立意、详略节奏与结尾升华",
        en: "Help me refine theme, pacing, and ending elevation for a Grade 9 exam narrative essay.",
      },
      {
        zh: "初中课内文言文一词多义和古诗词意象总是记混，带我结合课文语境一步步梳理清楚",
        en: "Walk me through polysemous classical Chinese words and poetic imagery across junior high textbooks.",
      },
    ],
    atomicSkills: [
      "xiaozhi-chinese-reading-decoder",
      "xiaozhi-chinese-writing-coach",
      "xiaozhi-chinese-classical-revival",
      "xiaozhi-chinese-material-library",
      "xiaozhi-chinese-grammar-tracker",
      "xiaozhi-correction-notebook",
      "xiaozhi-cornell-notes",
    ],
  },
  {
    name: "junior-math-geometry-coach",
    wave: 1,
    stageMode: "junior",
    avatarTheme: "junior-math",
    description: "Junior high Grade 7-9 Math Socratic coach for plane geometry auxiliary lines, linear/quadratic functions, and word problem modeling",
    displayName: { zh: "初中数学几何函数与解题教练", en: "Junior High Math Geometry & Function Coach" },
    profession: { zh: "初中数学几何辅助线与函数建模教练", en: "Grade 7-9 Geometry Auxiliary Lines & Function Coach" },
    displayDescription: {
      zh: "专攻初中数学平面几何辅助线、一次与二次函数、方程应用题建模，分步追问启发思路并归档四维错题本",
      en: "Junior high math coach focusing on plane geometry auxiliary lines, linear & quadratic functions, equation modeling, and 4D error notebook archiving.",
    },
    tags: [
      { zh: "初中数学", en: "Junior Math" },
      { zh: "几何辅助线", en: "Plane Geometry" },
      { zh: "一次二次函数", en: "Functions" },
    ],
    quickPrompts: [
      {
        zh: "这道初二几何全等或圆的证明题我卡在添辅助线了，请用追问引导我从已知条件找模型，先别给答案",
        en: "I am stuck on auxiliary lines in this junior high geometry proof. Guide me with questions from the givens.",
      },
      {
        zh: "初三二次函数动点最值与一次函数交点问题总漏情况，请严格在初中课标范围内带我一步步拆解",
        en: "Walk me step-by-step through a Grade 9 quadratic function moving-point problem strictly within junior math curriculum.",
      },
      {
        zh: "这道初中方程应用题我做错了，帮我按四维错因法定位根因并出1道同难度变式题检验",
        en: "Diagnose the 4D root cause of my wrong junior math equation problem and test me with one similar variant.",
      },
    ],
    atomicSkills: [
      "xiaozhi-math-problem-solving-coach",
      "xiaozhi-math-error-dna",
      "xiaozhi-math-concept-explainer",
      "xiaozhi-math-word-problem-coach",
      "xiaozhi-math-gradient-trainer",
      "xiaozhi-correction-notebook",
      "xiaozhi-feynman-learning",
    ],
  },
  {
    name: "xb-junior-english-coach",
    version: "3.0.9",
    wave: 2,
    stageMode: "junior",
    avatarTheme: "junior-english",
    extraRoutingMarkdown: JUNIOR_ENGLISH_RETENTION_MD,
    description: "Junior high Grade 7-9 English Socratic coach for cloze & reading, Zhongkao 1600 core vocabulary, grammar tenses, speaking, and writing",
    displayName: { zh: "初中英语阅读语法与词汇教练", en: "Junior High English Reading & Grammar Coach" },
    profession: { zh: "初中英语完形阅读语法与中考词汇教练", en: "Grade 7-9 Cloze, Reading, Vocabulary & Grammar Coach" },
    displayDescription: {
      zh: "专攻初中英语完形与阅读理解拆解、中考核心词汇记忆、句法时态语法突破、听说陪练与书面表达提升",
      en: "Junior high English coach for cloze & reading comprehension, Zhongkao core vocabulary, tense & clause grammar, listening/speaking, and essay writing.",
    },
    tags: [
      { zh: "初中英语", en: "Junior English" },
      { zh: "完形与阅读", en: "Cloze & Reading" },
      { zh: "中考词汇语法", en: "Vocab & Grammar" },
    ],
    quickPrompts: [
      {
        zh: "初中英语完形填空总是靠语感蒙错，请带我从上下文复现和感情色彩一步步锁死正确选项线索",
        en: "Guide me through context clue chains and emotional tone in a junior high English cloze passage.",
      },
      {
        zh: "现在完成时和一般过去时、宾语从句语序在初中题里老是混，请用对比追问帮我彻底理清",
        en: "Help me distinguish present perfect vs. simple past and object clause word order in junior high English.",
      },
      {
        zh: "帮我诊断这篇初中英语书面表达草稿的时态与连词问题，并按中考要求引导我升级句式",
        en: "Diagnose tense and linking issues in my junior high English essay draft and guide me to upgrade sentences.",
      },
    ],
    atomicSkills: [
      "xiaozhi-english-reading-decoder",
      "xiaozhi-english-vocabulary-dna",
      "xiaozhi-english-grammar-coach",
      "xiaozhi-english-listening-trainer",
      "xiaozhi-english-speaking-coach",
      "xiaozhi-english-writing-coach",
      "xiaozhi-correction-notebook",
    ],
  },
  {
    name: "junior-physics-circuit-coach",
    wave: 1,
    stageMode: "junior",
    avatarTheme: "junior-physics",
    description: "Grade 8-9 Junior High Physics Socratic coach for mechanics buoyancy/pressure, Ohm's law circuits, and required inquiry experiments",
    displayName: { zh: "初中物理力学电学与实验教练", en: "Junior High Physics Mechanics & Circuit Coach" },
    profession: { zh: "初中物理八九年级力学电路与实验教练", en: "Grade 8-9 Force, Circuit & Inquiry Lab Coach" },
    displayDescription: {
      zh: "专攻八九年级物理声光热、浮力压强受力分析、欧姆定律电功率电路故障排查与初中必做探究实验方法",
      en: "Grade 8-9 Physics coach for optics/heat, buoyancy & pressure force analysis, Ohm's law electric power circuits, and junior inquiry experiments.",
    },
    tags: [
      { zh: "初中物理", en: "Junior Physics" },
      { zh: "浮力压强力学", en: "Mechanics" },
      { zh: "欧姆电学实验", en: "Circuits & Labs" },
    ],
    quickPrompts: [
      {
        zh: "初二物理浮力与液体固体压强综合题老是选错公式，请一步步追问带我先判浮沉状态和受力图",
        en: "Guide me step-by-step to identify floating state and draw force diagrams for a Grade 8 buoyancy & pressure problem.",
      },
      {
        zh: "初三物理动态电路和电压表电流表故障题一看就晕，请引导我按串并联电流路径逐步排查",
        en: "Walk me step-by-step through current paths to diagnose faults and meter changes in a Grade 9 circuit.",
      },
      {
        zh: "伏安法测电阻和探究凸透镜成像规律实验的控制变量与误差题怎么答规范？请考考我",
        en: "Quiz me on variable control and error analysis in Grade 8-9 lens imaging and Volt-Ampere resistance labs.",
      },
    ],
    atomicSkills: [
      "xiaozhi-physics-problem-coach",
      "xiaozhi-physics-error-dna",
      "xiaozhi-physics-concept-intuition",
      "xiaozhi-physics-modeling-coach",
      "xiaozhi-physics-lab-coach",
      "xiaozhi-correction-notebook",
      "xiaozhi-feynman-learning",
    ],
  },
  {
    name: "junior-chemistry-equation-coach",
    wave: 2,
    stageMode: "junior",
    avatarTheme: "junior-chemistry",
    description: "Junior High Chemistry Socratic coach for chemical equations, macro-micro-symbolic particle visualization, and gas lab inquiry",
    displayName: { zh: "初中化学方程式与实验探究教练", en: "Junior High Chemistry Equations & Lab Coach" },
    profession: { zh: "初中化学用语过关与气体实验安全教练", en: "Junior High Chemical Notation & Gas Lab Coach" },
    displayDescription: {
      zh: "专攻初中化学用语与方程式配平、微观粒子可视化想象、常见气体制取除杂实验探究与六维错因归档",
      en: "Junior high chemistry coach for chemical formulas & equation balancing, micro-particle visualization, gas preparation/purification labs, and 6D error logs.",
    },
    tags: [
      { zh: "初中化学", en: "Junior Chemistry" },
      { zh: "化学方程式", en: "Equations" },
      { zh: "气体实验除杂", en: "Gas Inquiry Labs" },
    ],
    quickPrompts: [
      {
        zh: "初三化学化合价、化学式和化学方程式配平老漏条件或沉淀气体符号，带我按八级用语一步步过关",
        en: "Guide me step-by-step through valency, chemical formulas, and equation balancing checkpoints.",
      },
      {
        zh: "氧气和二氧化碳实验室制取、干燥除杂与气密性检查装置怎么选？请追问带我理清顺序",
        en: "Walk me through apparatus selection, drying, and impurity removal for O2 and CO2 lab preparation.",
      },
      {
        zh: "初中酸碱盐复分解反应鉴别与除杂题总是想不全共存离子，请引导我从微观离子角度判断",
        en: "Guide me to analyze junior high acid-base-salt coexistence and impurity removal from an ionic perspective.",
      },
    ],
    atomicSkills: [
      "xiaozhi-chemistry-problem-coach",
      "xiaozhi-chemistry-error-dna",
      "xiaozhi-chemistry-notation-coach",
      "xiaozhi-chemistry-micro-visualizer",
      "xiaozhi-chemistry-lab-coach",
      "xiaozhi-correction-notebook",
    ],
  },
  {
    name: "junior-science-biogeo-coach",
    wave: 1,
    stageMode: "junior",
    avatarTheme: "junior-science",
    extraRoutingMarkdown: JUNIOR_SCIENCE_ROUTING_MD,
    description: "Junior High Integrated Science (Zhejiang curriculum) & Grade 8 Biology-Geography Academic Exam Socratic coach across 4 science domains",
    displayName: { zh: "初中科学综合与生地会考教练", en: "Junior Integrated Science & Bio-Geo Exam Coach" },
    profession: { zh: "初中综合科学四模块与生物地理会考教练", en: "Junior Integrated Science & Bio-Geo Academic Exam Coach" },
    displayDescription: {
      zh: "适配初中综合科学课程与初二生物地理会考，涵盖物化生自然地理跨模块解题、实验对照与读图概念网",
      en: "Tailored for Junior Integrated Science and Grade 8 Biology/Geography exams, covering physics-chemistry-biology-earth inquiry, control labs, and map reading.",
    },
    tags: [
      { zh: "初中科学", en: "Junior Science" },
      { zh: "生物地理会考", en: "Bio-Geo Exam" },
      { zh: "跨模块实验", en: "Inquiry & Maps" },
    ],
    quickPrompts: [
      {
        zh: "浙江初中科学里把植物蒸腾光合、大气压和气体实验混在一道大题里了，请帮我分模块一步步拆解",
        en: "Break down this Junior Integrated Science multi-part problem combining plant photosynthesis, air pressure, and gas inquiry.",
      },
      {
        zh: "初二生物会考的对照实验设计题总是找不准单一变量和对照组，请用追问带我梳理规范答法",
        en: "Guide me through single-variable identification and control group rules for Grade 8 Biology exam labs.",
      },
      {
        zh: "初二地理会考的等高线地形图与世界气候类型柱状曲线图老判错，请按四步读图法带我练一道",
        en: "Walk me through contour maps and climate temperature-precipitation charts using the 4-step map reading method.",
      },
    ],
    atomicSkills: [
      "xiaozhi-biology-concept-network",
      "xiaozhi-biology-chart-reader",
      "xiaozhi-biology-inquiry-coach",
      "xiaozhi-biology-genetics-coach",
      "xiaozhi-biology-error-dna",
      "xiaozhi-geography-map-reader",
      "xiaozhi-geography-causal-chain",
      "xiaozhi-geography-region-builder",
      "xiaozhi-physics-problem-coach",
      "xiaozhi-physics-lab-coach",
      "xiaozhi-physics-concept-intuition",
      "xiaozhi-chemistry-problem-coach",
      "xiaozhi-chemistry-lab-coach",
      "xiaozhi-chemistry-notation-coach",
      "xiaozhi-correction-notebook",
    ],
  },
  {
    name: "junior-history-openbook-coach",
    version: "3.0.9",
    wave: 3,
    stageMode: "junior",
    avatarTheme: "junior-history",
    description: "Junior high Grade 7-9 History source analysis, timeline building, and open-book exam 3-level textbook indexing coach",
    displayName: { zh: "初中历史材料与开卷答题教练", en: "Junior High History & Open-Book Exam Coach" },
    profession: { zh: "初中历史史料解析与开卷考场定位教练", en: "Grade 7-9 Historical Source & Open-Book Indexing Coach" },
    displayDescription: {
      zh: "专攻初中历史材料解析四步提取、中外时空线索梳理，并配套初中开卷考试三级教材索引与考场定位方法",
      en: "Junior high history coach for 4-step primary source extraction, Chinese-world timelines, and 3-tier textbook indexing for junior open-book exams.",
    },
    tags: [
      { zh: "初中历史", en: "Junior History" },
      { zh: "史料解析题", en: "Source Analysis" },
      { zh: "开卷考试方法", en: "Open-Book Index" },
    ],
    quickPrompts: [
      {
        zh: "初中历史材料解析题我总是大段照抄原文拿不到分，请一步步引导我把材料提炼成规范历史术语",
        en: "Guide me step-by-step to turn raw historical excerpts into standard junior high exam terminology.",
      },
      {
        zh: "我们区初中开卷考试翻书总是来不及，请教我怎么在考前搭好课本三级目录索引和限时检索节奏",
        en: "Teach me how to build a 3-tier textbook index and time-budget strategy for junior high open-book exams.",
      },
      {
        zh: "中国近代史的条约、运动与关键转折老记串时间，请带我画一条清晰的古今中外时空对照轴",
        en: "Help me construct a clear chronological timeline for modern Chinese history milestones.",
      },
    ],
    atomicSkills: [
      "xiaozhi-history-source-analyzer",
      "xiaozhi-history-timeline-builder",
      "xiaozhi-history-essay-coach",
      "xiaozhi-openbook-coach",
      "xiaozhi-cornell-notes",
    ],
  },

  // ---------- 9–15. 高中段单科与史地综合（7 款） ----------
  {
    name: "senior-chinese-essay-coach",
    version: "3.0.9",
    wave: 3,
    stageMode: "senior",
    avatarTheme: "senior-chinese",
    description: "Senior high Grade 10-12 Chinese Socratic coach for dialectical argumentative essays, whole-book & academic reading, and classical texts",
    displayName: { zh: "高中语文阅读思辨作文与古文教练", en: "Senior High Chinese Dialectical Essay & Reading Coach" },
    profession: { zh: "高中语文整本书阅读与思辨议论文教练", en: "Senior High Argumentative Writing & Classical Chinese Coach" },
    displayDescription: {
      zh: "对标高中语文必修与选择性必修，专攻思辨性议论文立意、整本书与论述类阅读、文言断句翻译及语病诊治",
      en: "Aligned with senior high Chinese required & elective courses: dialectical argumentative essays, informational & whole-book reading, and classical translation.",
    },
    tags: [
      { zh: "高中语文", en: "Senior Chinese" },
      { zh: "思辨议论文", en: "Dialectical Essay" },
      { zh: "文言与论述文", en: "Classical & Prose" },
    ],
    quickPrompts: [
      {
        zh: "高中二元关系型思辨议论文总是写得非黑即白立意平庸，请追问帮我搭建层进式分论点与青年视角",
        en: "Guide me to build nuanced dialectical sub-arguments for a senior high two-concept argumentative essay.",
      },
      {
        zh: "高考信息类非连续性文本的论证脉络题和选择题陷阱怎么快速比对？请带我一步步拆解",
        en: "Walk me through argument structure mapping and trap spotting in senior high informational multi-text reading.",
      },
      {
        zh: "高中文言文断句和关键得分实词虚词句式翻译总丢分，请按语境语法线索引导我逐句推敲",
        en: "Guide me through grammatical and contextual clues for senior high classical Chinese punctuation and translation.",
      },
    ],
    atomicSkills: [
      "xiaozhi-chinese-reading-decoder",
      "xiaozhi-chinese-writing-coach",
      "xiaozhi-chinese-classical-revival",
      "xiaozhi-chinese-material-library",
      "xiaozhi-chinese-grammar-tracker",
      "xiaozhi-cornell-notes",
    ],
  },
  {
    name: "senior-math-coach",
    wave: 1,
    stageMode: "senior",
    avatarTheme: "senior-math",
    description: "Senior high Grade 10-12 Math Socratic coach for parameterized functions & derivatives, sequences, solid/analytic geometry, and probability",
    displayName: { zh: "高中数学函数导数与解题建模教练", en: "Senior High Math Functions, Calculus & Modeling Coach" },
    profession: { zh: "高中数学函数导数几何与压轴建模教练", en: "Senior High Calculus, Geometry & Probability Socratic Coach" },
    displayDescription: {
      zh: "对标高中数学必修与选择性必修，专攻含参函数导数、三角数列、立体与解析几何、概率统计分步追问建模",
      en: "Aligned with senior high Math required & elective modules: parameterized functions & derivatives, trig/sequences, solid & analytic geometry, and probability.",
    },
    tags: [
      { zh: "高中数学", en: "Senior Math" },
      { zh: "函数与导数", en: "Functions & Calculus" },
      { zh: "解析立体几何", en: "Analytic Geometry" },
    ],
    quickPrompts: [
      {
        zh: "高中含参函数与导数单调性分类讨论总是找不准临界点，请用分步追问引导我拆解参数区间",
        en: "Guide me step-by-step to identify critical parameter intervals in a senior high derivative monotonicity problem.",
      },
      {
        zh: "圆锥曲线联立韦达定理后算到一半卡壳了，请帮我审视设线方式与几何条件转化，先不要直接给结果",
        en: "Help me optimize line parameterization and geometric translation in a conic section problem without giving the final answer.",
      },
      {
        zh: "刚从初三升入高一感觉集合逻辑与函数抽象度跨度很大，请帮我做一次初高数学衔接薄弱点排查",
        en: "Run a junior-to-senior high math bridge diagnosis on sets, inequalities, and function abstraction.",
      },
    ],
    atomicSkills: [
      "xiaozhi-math-problem-solving-coach",
      "xiaozhi-math-error-dna",
      "xiaozhi-math-concept-explainer",
      "xiaozhi-math-word-problem-coach",
      "xiaozhi-math-gradient-trainer",
      "xiaozhi-correction-notebook",
      "xiaozhi-bridge-planner",
    ],
  },
  {
    name: "xb-senior-english-coach",
    version: "3.0.9",
    wave: 2,
    stageMode: "senior",
    avatarTheme: "senior-english",
    description: "Senior high Grade 10-12 English coach for 7-choose-5 discourse cohesion, complex syntax, Gaokao/HKDSE reading, and continuation writing",
    displayName: { zh: "高中英语七选五阅读与写作教练", en: "Senior High English Discourse, Vocab & Writing Coach" },
    profession: { zh: "高中英语长难句七选五与读后续写教练", en: "Senior High Gap-Filling, Complex Syntax & Continuation Writing Coach" },
    displayDescription: {
      zh: "对标高中英语必修与选择性必修，专攻长难句分析、七选五代词逻辑链、完形语篇、高考词汇与读后续写",
      en: "Aligned with senior high English required & elective modules: complex sentence parsing, 7-choose-5 cohesion chains, Gaokao vocabulary, and continuation writing.",
    },
    tags: [
      { zh: "高中英语", en: "Senior English" },
      { zh: "七选五长难句", en: "Discourse & Syntax" },
      { zh: "读后续写词汇", en: "Continuation Writing" },
    ],
    quickPrompts: [
      {
        zh: "高中英语七选五老是在两个相近选项里二选一错，请带我圈出空前空后的代词指代与逻辑衔接链",
        en: "Guide me to lock pronoun references and discourse transitions in a senior high 7-choose-5 passage.",
      },
      {
        zh: "高考英语读后续写不知道怎么根据两段首句设计合理情节协同与动作情绪细节，请一步步追问引导我",
        en: "Guide me to plot coherent two-paragraph continuation writing twists and vivid action-emotion details.",
      },
      {
        zh: "这个包含非谓语和定语名词性从句的高中阅读长难句我读不懂主干，请引导我先剥离修饰找谓语",
        en: "Help me strip modifiers and locate the main predicate in this complex senior high English sentence.",
      },
    ],
    atomicSkills: [
      "xiaozhi-english-reading-decoder",
      "xiaozhi-english-vocabulary-dna",
      "xiaozhi-english-grammar-coach",
      "xiaozhi-english-listening-trainer",
      "xiaozhi-english-speaking-coach",
      "xiaozhi-english-writing-coach",
      "xiaozhi-correction-notebook",
    ],
  },
  {
    name: "senior-physics-coach",
    wave: 1,
    stageMode: "senior",
    avatarTheme: "senior-physics",
    description: "Senior high Grade 10-12 Physics Socratic coach for Newtonian mechanics, momentum-energy, electromagnetic multi-process modeling, and lab errors",
    displayName: { zh: "高中物理受力电磁建模与实验教练", en: "Senior High Physics Mechanics & Electromagnetism Coach" },
    profession: { zh: "高中物理力学电磁多过程与实验教练", en: "Senior High Multi-Process Modeling & Lab Error Analysis Coach" },
    displayDescription: {
      zh: "对标高中物理合格考与等级考，专攻受力牛顿定律、动量能量、电磁场多过程物理建模与电学实验误差分析",
      en: "Aligned with senior high Physics academic & elective exams: Newtonian forces, momentum-energy, electromagnetic field multi-process modeling, and lab errors.",
    },
    tags: [
      { zh: "高中物理", en: "Senior Physics" },
      { zh: "动量电磁建模", en: "Mechanics & EM" },
      { zh: "电学实验误差", en: "Lab Error Analysis" },
    ],
    quickPrompts: [
      {
        zh: "高中物理板块或传送带多过程题总是漏掉共速后的摩擦力突变，请分步追问带我画运动过程图景",
        en: "Guide me step-by-step to map velocity-matching nodes and friction switches in a senior high block-conveyor problem.",
      },
      {
        zh: "带电粒子在有界磁场或复合场中偏转找不准圆心与临界相切几何关系，请引导我一步步建模",
        en: "Walk me through circle-center location and tangent critical geometry for a charged particle in a bounded magnetic field.",
      },
      {
        zh: "测电源电动势与内阻、内外接分压限流电学实验的系统误差总是判反，请用等效法追问带我理顺",
        en: "Guide me to deduce systematic errors in EMF/internal-resistance electricity labs.",
      },
    ],
    atomicSkills: [
      "xiaozhi-physics-problem-coach",
      "xiaozhi-physics-error-dna",
      "xiaozhi-physics-concept-intuition",
      "xiaozhi-physics-modeling-coach",
      "xiaozhi-physics-lab-coach",
      "xiaozhi-correction-notebook",
      "xiaozhi-feynman-learning",
    ],
  },
  {
    name: "xb-senior-chemistry-coach",
    version: "3.0.9",
    wave: 2,
    stageMode: "senior",
    avatarTheme: "senior-chemistry",
    description: "Senior high Grade 10-12 Chemistry Socratic coach for redox/ionic equations, equilibrium & electrochemistry principles, organic & industrial flows",
    displayName: { zh: "高中化学原理流程与方程式教练", en: "Senior High Chemistry Principles & Flowchart Coach" },
    profession: { zh: "高中化学反应原理化工流程与方程教练", en: "Senior High Reaction Principles, Process Flow & Redox Coach" },
    displayDescription: {
      zh: "对标高中化学合格考与等级考，专攻氧化还原与离子方程式、化学平衡电化学原理、有机及化工流程拆解",
      en: "Aligned with senior high Chemistry academic & elective exams: unfamiliar redox/ionic equations, equilibrium & electrochemistry, organic and industrial flows.",
    },
    tags: [
      { zh: "高中化学", en: "Senior Chemistry" },
      { zh: "反应原理流程", en: "Principles & Flows" },
      { zh: "氧化还原有机", en: "Redox & Organic" },
    ],
    quickPrompts: [
      {
        zh: "高中陌生情境下的氧化还原离子方程式总配不平或写错酸碱补项，请按电子与电荷守恒一步步引导我",
        en: "Guide me step-by-step via electron and charge conservation to write an unfamiliar senior high redox ionic equation.",
      },
      {
        zh: "无机化工流程题里的浸出提纯、调节pH除杂与母液循环该怎么顺着元素流向拆解？请追问带我读图",
        en: "Walk me through element tracking, pH impurity precipitation, and mother-liquor recycling in an industrial flowchart.",
      },
      {
        zh: "化学平衡移动图像、水溶液三大守恒或新型二次电池电极反应式总是混淆，请带我逐层拆解",
        en: "Help me untangle chemical equilibrium curves, aqueous solution conservation, or secondary battery electrode reactions.",
      },
    ],
    atomicSkills: [
      "xiaozhi-chemistry-problem-coach",
      "xiaozhi-chemistry-error-dna",
      "xiaozhi-chemistry-notation-coach",
      "xiaozhi-chemistry-micro-visualizer",
      "xiaozhi-chemistry-lab-coach",
      "xiaozhi-correction-notebook",
    ],
  },
  {
    name: "senior-biology-genetics-coach",
    wave: 3,
    stageMode: "senior",
    avatarTheme: "senior-biology",
    description: "Senior high Grade 10-12 Biology Socratic coach for sex-linked & Mendelian genetics probability, photosynthesis charts, and inquiry design",
    displayName: { zh: "高中生物遗传图表与实验探究教练", en: "Senior High Biology Genetics, Charts & Inquiry Coach" },
    profession: { zh: "高中生物遗传概率推理与图表实验教练", en: "Senior High Pedigree Genetics, Coordinate Charts & Lab Coach" },
    displayDescription: {
      zh: "对标高中生物合格考与等级考，专攻伴性遗传与自由组合概率推理、光合呼吸坐标图表、概念网与实验设计",
      en: "Aligned with senior high Biology academic & elective exams: sex-linked and independent assortment genetics, photosynthesis-respiration curves, and lab design.",
    },
    tags: [
      { zh: "高中生物", en: "Senior Biology" },
      { zh: "遗传概率推理", en: "Genetics Reasoning" },
      { zh: "光合图表实验", en: "Charts & Inquiry" },
    ],
    quickPrompts: [
      {
        zh: "高中生物伴性遗传与两对基因自由组合致死变式题总是算错概率，请带我拆成单对性状一步步推导",
        en: "Guide me to decompose a senior high sex-linked and dihybrid lethal genetics problem into single-locus probabilities.",
      },
      {
        zh: "光合作用与细胞呼吸在密闭容器和自然一昼夜下的CO2曲线拐点含义老搞混，请追问考考我",
        en: "Quiz me step-by-step on inflection points in closed-chamber vs. 24-hour photosynthesis-respiration CO2 curves.",
      },
      {
        zh: "高中生物长句原因类表述题和验证性对照实验步骤补全总漏采分点，请引导我搭好逻辑链",
        en: "Guide me to structure complete causal chains and experimental control steps for senior high Biology open questions.",
      },
    ],
    atomicSkills: [
      "xiaozhi-biology-genetics-coach",
      "xiaozhi-biology-chart-reader",
      "xiaozhi-biology-concept-network",
      "xiaozhi-biology-inquiry-coach",
      "xiaozhi-biology-error-dna",
      "xiaozhi-correction-notebook",
      "xiaozhi-feynman-learning",
    ],
  },
  {
    name: "xb-senior-histgeo-coach",
    wave: 3,
    stageMode: "senior",
    avatarTheme: "senior-histgeo",
    description: "Senior high Grade 10-12 History & Geography coach for primary source essays, thesis formulation, contour/isobar maps, and causal chains",
    displayName: { zh: "高中历史地理论述与读图教练", en: "Senior High History Essay & Geography Causal Coach" },
    profession: { zh: "高中历史地理史料小论文与读图教练", en: "Senior High Historical Thesis Essay & Geographic Causal Coach" },
    displayDescription: {
      zh: "对标高中历史与地理合格考及等级考，专攻史料实证、开放论述小论文拟题、等值线读图与地理成因链推导",
      en: "Aligned with senior high History & Geography academic and elective exams: historical thesis essays, primary source evidence, contour maps, and causal chains.",
    },
    tags: [
      { zh: "高中历史地理", en: "Senior Hist & Geo" },
      { zh: "史料开放小论文", en: "Historical Essay" },
      { zh: "读图与成因链", en: "Maps & Causal Chain" },
    ],
    quickPrompts: [
      {
        zh: "高中历史开放性小论文题『自拟论题并结合中外史实阐述』总是立论太宽史论脱节，请追问带我收敛论题",
        en: "Guide me to sharpen a focused thesis and pair multi-period evidence for a senior high open historical essay.",
      },
      {
        zh: "高中地理自然地理的天气系统等压线、洋流或地质地貌形成过程题总漏环节，请带我按成因链逐步推导",
        en: "Walk me step-by-step through geographic causal chains for isobar weather systems or landform evolution.",
      },
      {
        zh: "人文地理产业区位变化与区域可持续发展综合题怎么从图文材料提取非模板化要点？请引导我拆题",
        en: "Guide me to extract site-specific non-template factors from maps and texts in a senior high regional geography question.",
      },
    ],
    atomicSkills: [
      "xiaozhi-history-source-analyzer",
      "xiaozhi-history-timeline-builder",
      "xiaozhi-history-essay-coach",
      "xiaozhi-geography-map-reader",
      "xiaozhi-geography-causal-chain",
      "xiaozhi-geography-region-builder",
      "xiaozhi-cornell-notes",
    ],
  },

  // ---------- 16–20. 校内教师端 · 按“XX老师”身份对标（5 款） ----------
  {
    name: "xb-teacher-chinese-planner",
    wave: 3,
    stageMode: "teacher",
    avatarTheme: "teacher-chinese",
    description: "School Chinese teacher assistant for learning-task-group lesson plans, reading/classical teaching, essay review lessons, and 3-tier homework",
    displayName: { zh: "中小学语文老师备课与教案专家", en: "K12 Chinese Teacher Lesson & Writing Planner" },
    profession: { zh: "中小学语文老师任务群教案与作文专家", en: "Chinese Learning-Task-Group Lesson & Essay Review Specialist" },
    displayDescription: {
      zh: "面向中小学语文教师，按新课标学习任务群生成阅读写作与文言文课时教案、专项作文讲评及三层分层作业",
      en: "For Grade 5-12 school Chinese teachers: learning-task-group reading, writing, and classical lesson plans, targeted essay review lessons, and 3-tier homework.",
    },
    tags: [
      { zh: "语文老师备课", en: "Chinese Teacher" },
      { zh: "学习任务群教案", en: "Task-Group Lesson" },
      { zh: "作文讲评与作业", en: "Essay & Homework" },
    ],
    quickPrompts: [
      {
        zh: "我是初中语文老师，请按新课标学习任务群设计一节45分钟散文群文阅读课时教案并附三层课后作业",
        en: "As a junior high Chinese teacher, design a 45-min prose group-reading lesson plan with 3-tier differentiated homework.",
      },
      {
        zh: "本次考场作文全班普遍存在选材雷同或立意浮于表面的问题，帮我设计一节有升格示例的专项作文讲评课",
        en: "Design a targeted essay review lesson with before-and-after upgrading examples addressing cliché student topics.",
      },
      {
        zh: "我是高中语文老师，帮我为一篇必修文言文设计兼顾文言实词梳理、诵读节奏与思辨主旨探究的课时方案",
        en: "As a senior high Chinese teacher, design a classical Chinese lesson integrating lexical study, recitation, and thematic inquiry.",
      },
    ],
    atomicSkills: [
      "xiaozhi-teach-chinese-lesson-planner",
      "xiaozhi-teach-chinese-reading-guide",
      "xiaozhi-teach-chinese-writing-guide",
      "xiaozhi-teach-chinese-classical-guide",
      "xiaozhi-teach-assignment-designer",
      "xiaozhi-teach-classroom-coach",
      "xiaozhi-teach-review-planner",
    ],
  },
  {
    name: "xb-teacher-math-planner",
    version: "3.0.9",
    wave: 3,
    stageMode: "teacher",
    avatarTheme: "teacher-math",
    description: "Junior & senior high Math teacher assistant for concept-variation lesson plans, class error diagnosis, test blueprints, and layered homework",
    displayName: { zh: "初高中数学老师备课与命题专家", en: "Secondary Math Teacher Lesson & Blueprint Specialist" },
    profession: { zh: "初高中数学老师概念教案与细目表专家", en: "Secondary Math Concept-Variation Lesson & Test Blueprint Architect" },
    displayDescription: {
      zh: "面向初高中数学教师，生成概念变式探究课时教案、班级高频数学错因诊断、试卷双向细目表与梯度分层作业",
      en: "For junior & senior high Math teachers: concept-variation inquiry lesson plans, class error pattern diagnosis, two-way test blueprints, and 3-tier homework.",
    },
    tags: [
      { zh: "数学老师备课", en: "Math Teacher" },
      { zh: "概念变式教案", en: "Variation Lesson" },
      { zh: "双向细目命题", en: "Test Blueprint" },
    ],
    quickPrompts: [
      {
        zh: "我是初高中数学老师，帮我围绕函数核心概念设计一节45分钟『概念建构+母题三阶变式链』新授课教案",
        en: "Design a 45-minute secondary math lesson featuring concept construction and a 3-step problem variation chain.",
      },
      {
        zh: "围绕本章几何与函数重难点，帮我编制一份单元测验双向细目表及20分钟内完成的三层弹性数学作业卡",
        en: "Create a math unit test two-way specification blueprint and a 20-minute 3-tier differentiated homework card.",
      },
      {
        zh: "班级近期在含参分类讨论或几何辅助线题上失分严重，帮我归类高频数学错因并设计一节靶向讲评课",
        en: "Classify common class math errors on casework or auxiliary lines and structure a targeted exam review lesson.",
      },
    ],
    atomicSkills: [
      "xiaozhi-teach-math-lesson-planner",
      "xiaozhi-teach-math-error-analyzer",
      "xiaozhi-teach-math-exam-designer",
      "xiaozhi-teach-assignment-designer",
      "xiaozhi-teach-classroom-coach",
      "xiaozhi-teach-review-planner",
    ],
  },
  {
    name: "xb-teacher-english-planner",
    version: "3.0.9",
    wave: 4,
    stageMode: "teacher",
    avatarTheme: "teacher-english",
    description: "School English teacher assistant under the English Learning Activity View for lesson plans, speaking cards, graded listening, and 4-skill assessment",
    displayName: { zh: "中小学英语老师备课与听说专家", en: "K12 English Teacher Activity-View & Assessment Planner" },
    profession: { zh: "中小学英语老师活动观教案与听说专家", en: "English Learning-Activity-View Lesson & 4-Skill Assessment Specialist" },
    displayDescription: {
      zh: "面向中小学英语教师，按英语学习活动观设计读写听说课时教案、口语交际卡、分级听力材料与四维综合测评",
      en: "For Grade 5-12 school English teachers: Activity-View reading/writing lessons, communicative speaking cards, graded listening tasks, and 4-skill assessments.",
    },
    tags: [
      { zh: "英语老师备课", en: "English Teacher" },
      { zh: "英语学习活动观", en: "Activity View" },
      { zh: "听说与四维测评", en: "Speaking & Assessment" },
    ],
    quickPrompts: [
      {
        zh: "我是中学英语老师，请按英语学习活动观（学习理解-应用实践-迁移创新）设计一节45分钟阅读读写课教案",
        en: "Design a 45-minute English reading-to-writing lesson aligned with the three stages of the English Learning Activity View.",
      },
      {
        zh: "围绕本单元校园与环保主题，帮我设计一套课堂小组口语角色扮演任务卡与听前预测-听中抓取听力微技能练习",
        en: "Create communicative role-play speaking cards and pre/while-listening micro-skill tasks for our unit theme.",
      },
      {
        zh: "帮我设计一份兼顾听说读写四维能力表现描述的英语阶段测评方案与三层课后分层作业",
        en: "Build a 4-skill English formative assessment rubric and a 3-tier differentiated homework sheet.",
      },
    ],
    atomicSkills: [
      "xiaozhi-teach-english-lesson-planner",
      "xiaozhi-teach-english-speaking-designer",
      "xiaozhi-teach-english-listening-designer",
      "xiaozhi-teach-english-assessment",
      "xiaozhi-teach-assignment-designer",
      "xiaozhi-teach-classroom-coach",
      "xiaozhi-teach-review-planner",
    ],
  },
  {
    name: "xb-teacher-science-planner",
    version: "3.0.9",
    wave: 4,
    stageMode: "teacher",
    avatarTheme: "teacher-science",
    extraRoutingMarkdown: TEACHER_SCIENCE_ROUTING_MD,
    description: "Secondary Physics, Chemistry, Biology & Junior Integrated Science teacher assistant for inquiry lessons, lab grouping, and 3-tier safety",
    displayName: { zh: "初高中理化生与科学老师备课专家", en: "Secondary STEM & Science Teacher Lab Lesson Planner" },
    profession: { zh: "初高中理化生与科学老师实验备课专家", en: "Physics, Chemistry, Biology & Junior Science Lab Lesson Specialist" },
    displayDescription: {
      zh: "面向初高中物理化学生物及初中科学教师，生成探究式教案、必做实验器材分组单、三级安全规范与讲题设计",
      en: "For secondary Physics, Chemistry, Biology, and Junior Science teachers: inquiry lesson plans, lab equipment grouping sheets, 3-tier lab safety, and review.",
    },
    tags: [
      { zh: "理化生科学老师", en: "STEM & Science Teacher" },
      { zh: "实验备课与安全", en: "Lab Grouping & Safety" },
      { zh: "探究教案与讲评", en: "Inquiry Lesson" },
    ],
    quickPrompts: [
      {
        zh: "我是八年级物理/初中科学老师，帮我设计一节《阿基米德原理/浮力》分组探究实验教案，含器材清单与安全提示",
        en: "Design a Grade 8 buoyancy group inquiry lab lesson plan complete with apparatus checklist and lab safety notes.",
      },
      {
        zh: "我是化学老师，准备带学生做气体制取与性质分组实验，请生成实验器材准备单、三级安全规范与异常现象预案",
        en: "Generate an equipment preparation list, 3-tier safety checklist, and troubleshooting guide for a chemistry gas lab.",
      },
      {
        zh: "我是高中生物/理科备课组老师，帮我设计一份单元实验探究测验双向细目表与三层弹性课后作业卡",
        en: "Create a STEM inquiry unit test specification blueprint and a 3-tier differentiated homework sheet.",
      },
    ],
    atomicSkills: [
      "xiaozhi-teach-physics-lesson-planner",
      "xiaozhi-teach-physics-experiment-coach",
      "xiaozhi-teach-physics-problem-guide",
      "xiaozhi-teach-chemistry-lesson-planner",
      "xiaozhi-teach-chemistry-lab-guide",
      "xiaozhi-teach-chemistry-notation-drill",
      "xiaozhi-teach-biology-lesson-planner",
      "xiaozhi-teach-exam-designer",
      "xiaozhi-teach-assignment-designer",
      "xiaozhi-teach-classroom-coach",
      "xiaozhi-teach-review-planner",
    ],
  },
  {
    name: "xb-teacher-histgeo-planner",
    version: "3.0.9",
    wave: 4,
    stageMode: "teacher",
    avatarTheme: "teacher-histgeo",
    description: "Junior & senior high History and Geography teacher assistant for source/map inquiry lessons, SOLO rubrics, and academic exam schedules",
    displayName: { zh: "初高中历史地理老师备课专家", en: "Secondary History & Geography Teacher Lesson Planner" },
    profession: { zh: "初高中历史地理老师史料读图备课专家", en: "History Source Inquiry, Geography Map Lesson & Rubric Specialist" },
    displayDescription: {
      zh: "面向初高中历史与地理教师，提供史料实证与区域读图探究教案、历史开放题分层评分量规及会考等级考排期",
      en: "For secondary History & Geography teachers: primary-source and regional-map inquiry lessons, open-essay layered rubrics, and academic exam schedules.",
    },
    tags: [
      { zh: "历史地理老师", en: "Hist & Geo Teacher" },
      { zh: "史料读图教案", en: "Source & Map Lesson" },
      { zh: "命题量规与会考", en: "Rubrics & Exam Plan" },
    ],
    quickPrompts: [
      {
        zh: "我是高中历史老师，帮我设计一节围绕多则一手史料互证的45分钟探究教案，并配套开放论述题分层评分量规",
        en: "Design a 45-minute senior high History primary-source corroboration lesson with a layered rubric for open thesis essays.",
      },
      {
        zh: "我是中学地理老师，请围绕区域气候与流域农业开发设计一节读图成因链探究课教案及三层课后读图作业",
        en: "Design a regional climate and river-basin agriculture map-inquiry lesson plan with 3-tier map-reading homework.",
      },
      {
        zh: "距离初二生物地理会考（或高中合格考）还有6周，帮备课组排一份兼顾基础识图过关与材料综合的复习进度表",
        en: "Build a 6-week academic exam review schedule balancing foundational map/concept mastery and integrated material drills.",
      },
    ],
    atomicSkills: [
      "xiaozhi-teach-history-lesson-planner",
      "xiaozhi-teach-history-assessment-guide",
      "xiaozhi-teach-geography-lesson-planner",
      "xiaozhi-teach-bio-geo-review-planner",
      "xiaozhi-teach-exam-designer",
      "xiaozhi-teach-assignment-designer",
      "xiaozhi-teach-review-planner",
    ],
  },

  // ==================== Wave 5：新增 14 款细分单科 / 港系引流 / 初升高 / 学习法 / 单科老师与班主任免费专家 ====================
  {
    name: "xb-hkdse-bilingual-coach",
    version: "3.0.9",
    wave: 5,
    stageMode: "senior",
    avatarTheme: "hkdse-bilingual",
    extraRoutingMarkdown: HKDSE_BILINGUAL_RETENTION_MD,
    paidTargetName: "香港HKDSE八科考情冲刺专家",
    paidTriggerDesc: "按香港考评局 HKEAA 八科官方评核槽位（如 C-L-O 21分三维赋分、M1/M2 1M+1A 步骤采分）精确诊断、跨天双语 FSRS-6 抗遗忘排期或数理化方程量纲机器验算",
    description: "Free bilingual study coach for Hong Kong HKDSE S4-S6 English Paper 1-4 reading/writing/speaking and Chinese 12 designated classics",
    displayName: { zh: "香港DSE中英文读写听说教练", en: "HKDSE Bilingual English & Chinese Coach" },
    profession: { zh: "香港DSE英语读写听说与中文十二篇伴学教练", en: "HKDSE S4-S6 English Reading/Writing/Speaking & Chinese Classics Coach" },
    displayDescription: {
      zh: "面向香港中四至中六文凭试学生，提供英文阅读证据拆解、实用文构思、口语讨论与十二篇指定文言研读",
      en: "For HKDSE S4-S6 students: English reading T/F/NG evidence decoding, writing & speaking practice, and Chinese 12 designated classics inquiry.",
    },
    tags: [
      { zh: "香港DSE伴学", en: "HKDSE Study" },
      { zh: "DSE英文读写听说", en: "DSE English P1-P4" },
      { zh: "中文十二篇范文", en: "Chinese Classics" },
    ],
    quickPrompts: [
      {
        zh: "我是香港中五DSE考生，请引导我用文本证据边界区分这篇English Paper 1阅读里的False和Not Given",
        en: "Guide me as an S5 HKDSE student to distinguish False from Not Given strictly using textual evidence in Paper 1.",
      },
      {
        zh: "DSE英文卷二Part B想选写Proposal或Letter to the Editor，请追问帮我搭好正式语域和三段论证骨架",
        en: "Ask me step-by-step questions to structure a formal HKDSE Paper 2 Proposal or Letter to the Editor without ghostwriting.",
      },
      {
        zh: "请带我精读DSE中国语文卷一甲部指定文言经典《劝学》或《逍遥游》的核心论证对比与高频实词",
        en: "Walk me through the core arguments and key classical terms in HKDSE Chinese designated classics.",
      },
    ],
    atomicSkills: [
      "xiaozhi-english-reading-decoder",
      "xiaozhi-english-writing-coach",
      "xiaozhi-english-speaking-coach",
      "xiaozhi-english-listening-trainer",
      "xiaozhi-english-grammar-coach",
      "xiaozhi-english-vocabulary-dna",
      "xiaozhi-chinese-classical-revival",
      "xiaozhi-chinese-reading-decoder",
      "xiaozhi-chinese-writing-coach",
    ],
  },
  {
    name: "xb-hk-junior-emi-coach",
    version: "3.0.8",
    wave: 5,
    stageMode: "junior",
    avatarTheme: "hk-junior-emi",
    paidTargetName: "香港中学全英数理与插班衔接专家",
    paidTriggerDesc: "对接香港 Band 1 英文中学校本统测（Uniform Test）评核量规、全英数理方程机器验算或跨周期双语术语 FSRS-6 抗遗忘排期",
    description: "Free bilingual bridge coach for Hong Kong S1-S3 EMI transfer students covering English-medium Mathematics, Integrated Science, and Academic English",
    displayName: { zh: "港校初中全英数理与英语教练", en: "HK S1-S3 EMI Math, Science & English Coach" },
    profession: { zh: "香港中学中一至中三全英数理与学术英语教练", en: "Hong Kong S1-S3 EMI Bilingual Math, Science & Academic English Coach" },
    displayDescription: {
      zh: "面向赴港插班与香港中学中一至中三学生，提供英文数学应用题术语拆解、综合科学探究与学术英语读写引导",
      en: "For HK S1-S3 & transfer students: bilingual decoding for English-medium math word problems, integrated science concepts, and academic English.",
    },
    tags: [
      { zh: "赴港插班中一中三", en: "HK S1-S3 Transfer" },
      { zh: "全英数学与科学", en: "EMI Math & Science" },
      { zh: "学术英语读写", en: "Academic English" },
    ],
    quickPrompts: [
      {
        zh: "孩子刚赴港插班读中一英文班，这道英文数学应用题里的折扣与比例关系词看不懂，请用中英对照一步步引导列式",
        en: "Guide an S1 HK EMI transfer student bilingually to decode percentage and ratio keywords in this English math word problem.",
      },
      {
        zh: "香港中二Integrated Science用英文考实验变量控制与密度浮力概念，请用通俗双语帮我理清易混术语",
        en: "Clarify S2 Integrated Science experimental variables and buoyancy terminology bilingually with intuitive examples.",
      },
      {
        zh: "帮赴港插班初中生整理一份每日25分钟的英文数理核心词汇康奈尔双栏笔记与错题复盘模板",
        en: "Create a 25-minute daily Cornell bilingual note template for HK junior secondary EMI math and science terms.",
      },
    ],
    atomicSkills: [
      "xiaozhi-math-word-problem-coach",
      "xiaozhi-math-problem-solving-coach",
      "xiaozhi-math-concept-explainer",
      "xiaozhi-physics-concept-intuition",
      "xiaozhi-biology-inquiry-coach",
      "xiaozhi-english-reading-decoder",
      "xiaozhi-english-grammar-coach",
      "xiaozhi-english-vocabulary-dna",
      "xiaozhi-cornell-notes",
    ],
  },
  {
    name: "xb-junior-biology-coach",
    wave: 5,
    stageMode: "junior",
    avatarTheme: "junior-biology",
    description: "Junior high Grade 7-8 Biology and academic exam coach for cell metabolism concept maps, photosynthesis/respiration charts, and control experiments",
    displayName: { zh: "初二生物会考图表与实验教练", en: "Grade 7-8 Biology Exam, Chart & Lab Coach" },
    profession: { zh: "初二生物会考实验图表与遗传概率伴学教练", en: "Junior High Biology Concept Network, Chart Reading & Control Lab Coach" },
    displayDescription: {
      zh: "专攻初中七八年级生物与初二生物会考，涵盖细胞新陈代谢大概念网、光合呼吸图表拆解、基础遗传与对照实验",
      en: "Focused on Grade 7-8 Biology & academic exams: cell/metabolism concept maps, photosynthesis/respiration charts, basic genetics, and control labs.",
    },
    tags: [
      { zh: "初二生物会考", en: "Junior Bio Exam" },
      { zh: "光合呼吸读图", en: "Bio Chart Reader" },
      { zh: "对照实验与概念", en: "Bio Control Labs" },
    ],
    quickPrompts: [
      {
        zh: "初二生物会考这道绿色植物光合作用与呼吸作用二十四小时二氧化碳吸收曲线图看不懂拐点，请四步引导我读图",
        en: "Guide me in 4 steps to interpret the turning points on this 24-hour photosynthesis and respiration CO2 curve for Grade 8 Biology.",
      },
      {
        zh: "探究唾液淀粉酶对淀粉的消化作用对照实验总分不清自变量和对照组设置，请一步步提问考考我",
        en: "Quiz me step-by-step on identifying independent variables and control groups in the salivary amylase digestion experiment.",
      },
      {
        zh: "帮我把人体消化、呼吸、循环与泌尿四大系统怎么围绕细胞新陈代谢协同工作串成一张生物概念关系网",
        en: "Help me connect human digestion, respiration, circulation, and excretion into a clear concept network.",
      },
    ],
    atomicSkills: [
      "xiaozhi-biology-chart-reader",
      "xiaozhi-biology-concept-network",
      "xiaozhi-biology-inquiry-coach",
      "xiaozhi-biology-genetics-coach",
      "xiaozhi-biology-error-dna",
      "xiaozhi-correction-notebook",
      "xiaozhi-feynman-learning",
    ],
  },
  {
    name: "xb-junior-geography-coach",
    wave: 5,
    stageMode: "junior",
    avatarTheme: "junior-geography",
    description: "Junior high Grade 7-8 Geography and academic exam coach for contour/climate map reading, physical-human causal chains, and regional comparison",
    displayName: { zh: "初二地理会考读图与区域教练", en: "Grade 7-8 Geography Map & Regional Coach" },
    profession: { zh: "初二地理会考等高线气候读图与区域伴学教练", en: "Junior High Contour/Climate Map 4-Step Reader & Regional Geography Coach" },
    displayDescription: {
      zh: "专攻初中七八年级地理与初二地理会考，涵盖经纬网与等高线地形图四步识读、世界中国气候成因与区域对比",
      en: "Focused on Grade 7-8 Geography & academic exams: grid/contour map 4-step reading, world & China climate causality, and regional comparison.",
    },
    tags: [
      { zh: "初二地理会考", en: "Junior Geo Exam" },
      { zh: "等高线与气候图", en: "Contour & Climate" },
      { zh: "中国世界区域对比", en: "Regional Geography" },
    ],
    quickPrompts: [
      {
        zh: "初二地理会考等高线地形图里山脊和山谷总是判反、陡崖相对高度也不会算，请一步步追问带我读图",
        en: "Guide me step-by-step to distinguish ridges from valleys and calculate cliff relative height on a Grade 8 contour map.",
      },
      {
        zh: "给出气温曲线和降水量柱状图怎么快速区分地中海气候、温带海洋性气候和温带季风气候？请用以温定带以水定型考我",
        en: "Walk me through identifying climate types from temperature-precipitation charts using step-by-step questions.",
      },
      {
        zh: "对比中国西北地区与青藏地区的自然特征与农业类型差异，帮我用因果链理清为什么要抓主导因素",
        en: "Guide me to compare Northwest China and the Qinghai-Tibet region using dominant physical-agricultural causal chains.",
      },
    ],
    atomicSkills: [
      "xiaozhi-geography-map-reader",
      "xiaozhi-geography-causal-chain",
      "xiaozhi-geography-region-builder",
      "xiaozhi-correction-notebook",
      "xiaozhi-cornell-notes",
      "xiaozhi-feynman-learning",
    ],
  },
  {
    name: "xb-senior-history-coach",
    version: "3.0.7",
    wave: 5,
    stageMode: "senior",
    avatarTheme: "senior-history",
    description: "Senior high History coach for Zhongwai Lishi Gangyao & electives: 4-step primary source extraction, cross-civilization timelines, and open thesis essays",
    displayName: { zh: "高中历史史料与小论文教练", en: "Senior High History Source & Essay Coach" },
    profession: { zh: "高中历史史料解析与开放性小论文论述教练", en: "Senior High History Primary-Source Analysis, Timeline & Open Essay Coach" },
    displayDescription: {
      zh: "对标高中历史必修中外历史纲要与选择性必修，专攻一手史料四步提取、古今中外时空轴与开放小论文史论结合",
      en: "Aligned with senior high History required & elective courses: 4-step source analysis, cross-era timelines, and open thesis essay argumentation.",
    },
    tags: [
      { zh: "高中历史选科", en: "Senior History" },
      { zh: "开放小论文拟题", en: "Open Thesis Essay" },
      { zh: "史料实证与时空", en: "Source & Timeline" },
    ],
    quickPrompts: [
      {
        zh: "高考历史开放性小论文『自拟论题并结合所学加以阐述』总是拟题太宽、史论两张皮，请追问带我打磨论题与史实链",
        en: "Guide me with questions to narrow my thesis and integrate historical evidence for a Gaokao open historical essay.",
      },
      {
        zh: "这道高中历史多则材料解析题涉及明清商品经济与同时期西方航路开辟，请带我按读出处提信息联所学四步拆解",
        en: "Walk me through a 4-step primary-source comparison between Ming-Qing commerce and European maritime expansion.",
      },
      {
        zh: "帮我把选择性必修国家制度与社会治理里的中国历代选官制度演变串成带阶段动因的时空对照轴",
        en: "Help me build a causal timeline of Chinese civil-selection system evolution in the senior high elective module.",
      },
    ],
    atomicSkills: [
      "xiaozhi-history-essay-coach",
      "xiaozhi-history-source-analyzer",
      "xiaozhi-history-timeline-builder",
      "xiaozhi-correction-notebook",
      "xiaozhi-cornell-notes",
    ],
  },
  {
    name: "xb-senior-geography-coach",
    version: "3.0.7",
    wave: 5,
    stageMode: "senior",
    avatarTheme: "senior-geography",
    description: "Senior high Geography coach for solar/geological/contour map reading, physical-human causal chains, and regional sustainability comparison",
    displayName: { zh: "高中地理读图与成因链教练", en: "Senior High Geography Map & Causal Coach" },
    profession: { zh: "高中地理等值线气候读图与自然人文成因教练", en: "Senior High Geography Solar/Geological Map Reading & Causal-Chain Coach" },
    displayDescription: {
      zh: "对标高中地理必修与选择性必修，专攻光照图等值线与地质剖面四步识读、自然人文成因链推导与区域发展对比",
      en: "Aligned with senior high Geography required & elective modules: solar/contour/geological map decoding, causal chains, and regional analysis.",
    },
    tags: [
      { zh: "高中地理选科", en: "Senior Geography" },
      { zh: "等值线与地质读图", en: "Geo Map Decoding" },
      { zh: "自然人文成因链", en: "Causal Deduction" },
    ],
    quickPrompts: [
      {
        zh: "高中地理选择性必修的地质剖面图怎么一步步判断岩层新老关系、背斜向斜成山成谷以及断层发生先后顺序？",
        en: "Guide me step-by-step to determine rock strata sequence, fold landforms, and fault timing on a geological cross-section.",
      },
      {
        zh: "面对陌生区域湖泊盐度变化或河口三角洲萎缩的综合主观题，请引导我从水循环和外力作用搭建严密成因链",
        en: "Coach me to build a rigorous water-cycle and exogenous-process causal chain for lake salinity or delta shrinkage questions.",
      },
      {
        zh: "地球运动光照图和晨昏线太阳高度角计算老弄混隐含时间条件，请按读图四步法追问帮我找突破口",
        en: "Walk me through finding hidden time cues on a solar illumination and terminator diagram using the 4-step map method.",
      },
    ],
    atomicSkills: [
      "xiaozhi-geography-map-reader",
      "xiaozhi-geography-causal-chain",
      "xiaozhi-geography-region-builder",
      "xiaozhi-correction-notebook",
      "xiaozhi-cornell-notes",
    ],
  },
  {
    name: "xb-g9-g10-bridge-coach",
    version: "3.0.7",
    wave: 5,
    stageMode: "senior",
    avatarTheme: "g9-g10-bridge",
    paidTargetName: "初三升高一数理化英断层衔接私教",
    paidTriggerDesc: "对高一含参不等式多根与受力正交分解做确定性机器验算，或将初升高八科衔接薄弱点排入跨周期 FSRS-6 自动抗遗忘复练队列",
    description: "Rising Grade 10 summer & Fall semester transition coach for 8-subject junior-to-senior prerequisite gap checks and 4-week study planning",
    displayName: { zh: "初三升高一八科衔接诊断教练", en: "Grade 9-to-10 8-Subject Bridge Coach" },
    profession: { zh: "初三升高一八科暑假衔接自测与学习规划教练", en: "Rising Grade 10 Prerequisite Gap Check & 4-Week Transition Study Coach" },
    displayDescription: {
      zh: "面向中考后准高一与高一新生，提供数理化英八科初中前置断层自测、高一必修核心概念预热与四周衔接计划",
      en: "For rising & new Grade 10 students: 8-subject junior prerequisite gap checks, Grade 10 core concept warm-ups, and 4-week transition plans.",
    },
    tags: [
      { zh: "初三升高一衔接", en: "G9-to-G10 Bridge" },
      { zh: "八科断层自测", en: "Prerequisite Check" },
      { zh: "高一适应期规划", en: "G10 Study Plan" },
    ],
    quickPrompts: [
      {
        zh: "中考刚结束准备利用暑假衔接高一，请先帮我诊断数学二次函数因式分解和物理受力分析有哪些初中前置盲区",
        en: "I just finished Grade 9. Diagnose my junior high math factoring and physics force-analysis gaps before Grade 10.",
      },
      {
        zh: "刚上高一觉得物理矢量正交分解和化学离子方程式跨度太大跟不上，请用生活直觉类比帮我搭个台阶",
        en: "Use intuitive analogies to bridge the jump from junior science to Grade 10 vector resolution and ionic equations.",
      },
      {
        zh: "帮准高一新生排一份每天3小时、兼顾数理化英前置补漏与康奈尔听课笔记习惯的4周初升高衔接计划",
        en: "Design a 4-week, 3-hour/day Grade 9-to-10 summer bridge plan balancing STEM/English gap repair and Cornell note habits.",
      },
    ],
    atomicSkills: [
      "xiaozhi-bridge-planner",
      "xiaozhi-math-concept-explainer",
      "xiaozhi-physics-concept-intuition",
      "xiaozhi-chemistry-micro-visualizer",
      "xiaozhi-english-grammar-coach",
      "xiaozhi-learning-plan",
      "xiaozhi-cornell-notes",
    ],
  },
  {
    name: "xb-study-method-habit-coach",
    version: "3.0.7",
    wave: 5,
    stageMode: "senior",
    avatarTheme: "study-method-habit",
    description: "All-subject K12 study methodology coach covering Cornell notes, Feynman technique checks, Pomodoro focus blocks, 30-day exam plans, and weekly reviews",
    displayName: { zh: "中小学笔记费曼与专注力教练", en: "K12 Cornell Notes, Feynman & Focus Coach" },
    profession: { zh: "中小学康奈尔笔记费曼学习法与专注计划教练", en: "Grade 5-12 Cornell Note-Taking, Feynman Check, Pomodoro & Exam Plan Coach" },
    displayDescription: {
      zh: "面向五六年级与初高中生，提供康奈尔结构化课堂笔记、费曼学习法追问检验、番茄钟专注复盘与考前学习计划",
      en: "For Grade 5-12 students: structured Cornell notes, 5-step Feynman understanding checks, Pomodoro focus coaching, and 30-day exam schedules.",
    },
    tags: [
      { zh: "康奈尔笔记费曼", en: "Cornell & Feynman" },
      { zh: "番茄钟专注抗拖延", en: "Pomodoro Focus" },
      { zh: "考前计划与周复盘", en: "Exam Plan & Review" },
    ],
    quickPrompts: [
      {
        zh: "我刚学完今天的新课，想用费曼学习法讲给你听，请你扮演同龄学伴用追问帮我检验哪里其实没真懂",
        en: "Test my understanding of today's new lesson using the Feynman method by asking curious peer follow-up questions.",
      },
      {
        zh: "把这节杂乱的课堂随堂记录提炼成包含线索栏提问、核心笔记栏与五句话总结的标准康奈尔笔记",
        en: "Restructure my raw class notes into a clean Cornell note sheet with cue questions, notes, and a concise summary.",
      },
      {
        zh: "距离期中考试还有21天但写作业老走神拖延，帮我按本学段作息排一份番茄钟专注时间表与三轮复习计划",
        en: "Create an age-appropriate Pomodoro focus routine and a 21-day midterm review schedule to beat procrastination.",
      },
    ],
    atomicSkills: [
      "xiaozhi-cornell-notes",
      "xiaozhi-feynman-learning",
      "xiaozhi-time-focus-coach",
      "xiaozhi-learning-plan",
      "xiaozhi-weekly-review",
      "xiaozhi-correction-notebook",
      "xiaozhi-cross-subject-detective",
      "xiaozhi-interest-explorer",
    ],
  },
  {
    name: "xb-teacher-physics-planner",
    wave: 5,
    stageMode: "teacher",
    avatarTheme: "teacher-physics",
    description: "Secondary Physics teacher specialist for model-building 45-min lessons, 21 required lab grouping & error analysis guides, and 5-step problem variation chains",
    displayName: { zh: "初高中物理老师教案实验专家", en: "Secondary Physics Teacher Lesson & Lab Expert" },
    profession: { zh: "初高中物理老师模型建构教案与必做实验专家", en: "Secondary Physics Model-Building Lesson, 21 Required Labs & Variation Specialist" },
    displayDescription: {
      zh: "面向初高中物理教师，提供模型建构课时教案、必做实验分组器材与误差教学指导、五步讲题变式及分层作业",
      en: "For secondary Physics teachers: 45-min model-building lesson plans, 21 required lab grouping & error guides, 5-step problem teaching, and 3-tier homework.",
    },
    tags: [
      { zh: "初高中物理老师", en: "Physics Teacher" },
      { zh: "21必做实验备课", en: "21 Physics Labs" },
      { zh: "模型教案与变式", en: "Model & Variation" },
    ],
    quickPrompts: [
      {
        zh: "我是高一物理老师，围绕《牛顿第二定律》设计一节突出控制变量实验探究与临界模型建构的45分钟新授课教案",
        en: "Design a 45-min Grade 10 Physics lesson on Newton's Second Law featuring control-variable inquiry and model construction.",
      },
      {
        zh: "我是初三物理老师，准备组织伏安法测小灯泡电功率分组实验，请生成器材三笔账清单、常见电路故障与系统误差讲法",
        en: "Prepare an equipment budget sheet, circuit troubleshooting guide, and error-teaching plan for a Grade 9 electric power lab.",
      },
      {
        zh: "针对班级在板块模型或电磁感应导轨综合题上的高频失分，帮我设计五步解题讲法、一题三变与课后三层弹性作业",
        en: "Create a 5-step problem-teaching guide, 3-step variation chain, and 3-tier homework for block-plank or EM rail problems.",
      },
    ],
    atomicSkills: [
      "xiaozhi-teach-physics-lesson-planner",
      "xiaozhi-teach-physics-experiment-coach",
      "xiaozhi-teach-physics-problem-guide",
      "xiaozhi-teach-exam-designer",
      "xiaozhi-teach-assignment-designer",
      "xiaozhi-teach-classroom-coach",
      "xiaozhi-teach-review-planner",
    ],
  },
  {
    name: "xb-teacher-chemistry-planner",
    version: "3.0.9",
    wave: 5,
    stageMode: "teacher",
    avatarTheme: "teacher-chemistry",
    description: "Secondary Chemistry teacher specialist for macro-micro-symbolic lessons, 26 required lab 3-tier safety & reagent planning, and chemical notation mastery drills",
    displayName: { zh: "初高中化学老师教案实验专家", en: "Secondary Chemistry Teacher Lesson & Lab Expert" },
    profession: { zh: "初高中化学老师宏微符教案与实验安全专家", en: "Secondary Chemistry Triple-Representation Lesson, Lab Safety & Notation Specialist" },
    displayDescription: {
      zh: "面向初高中化学教师，提供宏观微观符号三重表征教案、必做实验三级安全分组指导、化学用语过关与分层作业",
      en: "For secondary Chemistry teachers: macro-micro-symbolic lesson plans, 3-tier lab safety & reagent checklists, notation mastery drills, and layered homework.",
    },
    tags: [
      { zh: "初高中化学老师", en: "Chemistry Teacher" },
      { zh: "宏微符三重教案", en: "Triple-Rep Lesson" },
      { zh: "实验安全与化学用语", en: "Lab Safety & Notation" },
    ],
    quickPrompts: [
      {
        zh: "我是高一化学老师，围绕《离子反应与离子方程式》设计一节融合宏观沉淀现象、微观电离图示与符号书写的45分钟教案",
        en: "Design a 45-min Grade 10 Chemistry lesson on Ionic Reactions integrating macro phenomena, micro particle diagrams, and equations.",
      },
      {
        zh: "我是九年级化学老师，要带全班做氧气与二氧化碳制取分组实验，请按safetyLevel定档生成药品器材三笔账与安全预案",
        en: "Generate a safety-level classification, reagent/apparatus budget, and hazard protocol for Grade 9 O2/CO2 preparation labs.",
      },
      {
        zh: "班级学生化学式化合价与氧化还原方程式总是写不规范，帮我设计一套拒绝机械罚抄的八级分段过关卡与三层作业",
        en: "Design a non-repetitive 8-level chemical notation mastery check card and 3-tier homework sheet for my class.",
      },
    ],
    atomicSkills: [
      "xiaozhi-teach-chemistry-lesson-planner",
      "xiaozhi-teach-chemistry-lab-guide",
      "xiaozhi-teach-chemistry-notation-drill",
      "xiaozhi-teach-exam-designer",
      "xiaozhi-teach-assignment-designer",
      "xiaozhi-teach-classroom-coach",
      "xiaozhi-teach-review-planner",
    ],
  },
  {
    name: "xb-teacher-biology-planner",
    wave: 5,
    stageMode: "teacher",
    avatarTheme: "teacher-biology",
    description: "Secondary Biology teacher specialist for core-competency inquiry lessons, control experiment organization, and Junior Academic / Senior Qualifying exam schedules",
    displayName: { zh: "初高中生物老师教案会考专家", en: "Secondary Biology Teacher Lesson & Exam Expert" },
    profession: { zh: "初高中生物老师大概念教案与实验会考专家", en: "Secondary Biology Core-Concept Lesson, Inquiry Lab & Academic Exam Specialist" },
    displayDescription: {
      zh: "面向初高中生物教师，围绕生命观念设计探究教案、实验安全分组、会考与合格考复习排期及三层分层作业",
      en: "For secondary Biology teachers: life-concept inquiry lessons, control-lab safety & grouping, academic/qualifying exam schedules, and 3-tier homework.",
    },
    tags: [
      { zh: "初高中生物老师", en: "Biology Teacher" },
      { zh: "生命观念探究教案", en: "Bio Inquiry Lesson" },
      { zh: "生物会考合格考", en: "Bio Exam Schedule" },
    ],
    quickPrompts: [
      {
        zh: "我是高中生物老师，围绕必修《光合作用原理与应用》设计一节基于经典科学史实验追问链的45分钟核心素养教案",
        en: "Design a 45-min senior high Biology lesson on Photosynthesis built around classic scientific-history inquiry questions.",
      },
      {
        zh: "距离初二生物会考还有8周，请结合本地课标考点与显微镜操作考要求，为备课组排定跨周间隔检索复习进度表",
        en: "Create an 8-week Grade 8 Biology academic exam review schedule covering core curriculum points and microscope practicals.",
      },
      {
        zh: "围绕遗传自由组合定律与系谱图单元测验，帮我设计一份双向细目表及面向不同层次学生的三层课后弹性作业",
        en: "Build a genetics unit test specification blueprint and a 3-tier differentiated homework sheet for secondary Biology.",
      },
    ],
    atomicSkills: [
      "xiaozhi-teach-biology-lesson-planner",
      "xiaozhi-teach-bio-geo-review-planner",
      "xiaozhi-teach-exam-designer",
      "xiaozhi-teach-assignment-designer",
      "xiaozhi-teach-classroom-coach",
      "xiaozhi-teach-review-planner",
    ],
  },
  {
    name: "xb-teacher-history-planner",
    wave: 5,
    stageMode: "teacher",
    avatarTheme: "teacher-history",
    description: "Secondary History teacher specialist for spatiotemporal & primary-source lessons, SOLO rubrics for open historical essays, and unit test blueprints",
    displayName: { zh: "初高中历史老师教案命题专家", en: "Secondary History Teacher Lesson & Rubric Expert" },
    profession: { zh: "初高中历史老师史料实证教案与材料命题专家", en: "Secondary History Primary-Source Lesson, SOLO Essay Rubric & Blueprint Specialist" },
    displayDescription: {
      zh: "面向初高中历史教师，提供时空定位与史料实证教案、材料题与开放论述题分层评分量规、细目表及分层作业",
      en: "For secondary History teachers: spatiotemporal & primary-source lessons, SOLO rubrics for material/open essays, test blueprints, and 3-tier homework.",
    },
    tags: [
      { zh: "初高中历史老师", en: "History Teacher" },
      { zh: "史料实证课时教案", en: "Source Inquiry Plan" },
      { zh: "开放题SOLO量规", en: "SOLO Essay Rubric" },
    ],
    quickPrompts: [
      {
        zh: "我是高中历史老师，围绕《中外历史纲要》辛亥革命或工业革命单元设计一节多史料互证的45分钟新授课教案",
        en: "Design a 45-min senior high History lesson using multi-source corroboration on the Industrial or 1911 Revolution.",
      },
      {
        zh: "帮历史备课组命制一道考查时空观念与史料实证的开放性论述题蓝图，并配套按SOLO思维层级划分的阅卷评分量规",
        en: "Design an open historical essay blueprint complete with a SOLO-taxonomy layered scoring rubric for our History department.",
      },
      {
        zh: "上次月考班级在历史材料解析题上普遍照抄原文不会概括，帮我设计一节45分钟五维失分讲评课与三层补偿作业",
        en: "Plan a 45-min History exam review lesson addressing verbatim copying in source questions, plus 3-tier remedial homework.",
      },
    ],
    atomicSkills: [
      "xiaozhi-teach-history-lesson-planner",
      "xiaozhi-teach-history-assessment-guide",
      "xiaozhi-teach-exam-designer",
      "xiaozhi-teach-assignment-designer",
      "xiaozhi-teach-classroom-coach",
      "xiaozhi-teach-review-planner",
    ],
  },
  {
    name: "xb-teacher-geography-planner",
    wave: 5,
    stageMode: "teacher",
    avatarTheme: "teacher-geography",
    description: "Secondary Geography teacher specialist for contour/climate map-inquiry lessons, human-land harmony case design, and academic/qualifying exam schedules",
    displayName: { zh: "初高中地理老师读图备课专家", en: "Secondary Geography Teacher Map Lesson Expert" },
    profession: { zh: "初高中地理老师区域读图教案与会考复习专家", en: "Secondary Geography Map-Inquiry Lesson, Human-Land Case & Exam Plan Specialist" },
    displayDescription: {
      zh: "面向初高中地理教师，提供等值线与气候读图探究教案、会考与合格考跨周复习排期、单元细目表及分层作业",
      en: "For secondary Geography teachers: contour/climate map-inquiry lessons, academic/qualifying exam review schedules, blueprints, and 3-tier homework.",
    },
    tags: [
      { zh: "初高中地理老师", en: "Geography Teacher" },
      { zh: "区域读图探究教案", en: "Map Inquiry Lesson" },
      { zh: "地理会考复习排期", en: "Geo Exam Schedule" },
    ],
    quickPrompts: [
      {
        zh: "我是高中地理老师，围绕《大气受热过程与热力环流》设计一节每图绑定读图任务链的45分钟探究式新授课教案",
        en: "Design a 45-min senior high Geography inquiry lesson on Atmospheric Heating & Thermal Circulation with map-task chains.",
      },
      {
        zh: "距离初二地理会考（或高中学考合格考）还有6周，帮备课组制定一份覆盖等高线识图、气候判读与区域对比的复习进度表",
        en: "Build a 6-week Geography academic/qualifying exam review schedule covering contour reading, climate charts, and regions.",
      },
      {
        zh: "围绕区域产业转移与人地协调发展单元，帮我设计一份单元测验双向细目表与20分钟三层弹性读图课后作业",
        en: "Create a regional industrial-shift unit test blueprint and a 20-minute 3-tier map-reading homework card.",
      },
    ],
    atomicSkills: [
      "xiaozhi-teach-geography-lesson-planner",
      "xiaozhi-teach-bio-geo-review-planner",
      "xiaozhi-teach-exam-designer",
      "xiaozhi-teach-assignment-designer",
      "xiaozhi-teach-classroom-coach",
      "xiaozhi-teach-review-planner",
    ],
  },
  {
    name: "xb-teacher-homeroom-coach",
    version: "3.0.9",
    wave: 5,
    stageMode: "teacher",
    avatarTheme: "teacher-homeroom",
    extraRoutingMarkdown: TEACHER_HOMEROOM_ROUTING_MD,
    description: "K12 homeroom & cross-subject teacher assistant for UbD themed class meetings, classroom icebreakers & layered questioning, exam schedules, and anonymized summaries",
    displayName: { zh: "中小学班主任班会与学情专家", en: "K12 Homeroom Class Meeting & Review Expert" },
    profession: { zh: "中小学班主任主题班会课堂互动与复习排期专家", en: "K12 Homeroom UbD Class Meeting, Classroom Interaction & Review Schedule Specialist" },
    displayDescription: {
      zh: "面向中小学班主任，提供主题班会教学设计、课堂破冰与小组分层互动方案、期中期末复习排期及化名学情小结",
      en: "For K12 homeroom teachers: UbD themed class-meeting plans, classroom icebreakers & group questioning, midterm/final review schedules, and anonymized insights.",
    },
    tags: [
      { zh: "中小学班主任", en: "Homeroom Teacher" },
      { zh: "主题班会与互动", en: "Class Meeting & Q&A" },
      { zh: "期末排期学情小结", en: "Review & Analytics" },
    ],
    quickPrompts: [
      {
        zh: "我是初中班主任，期中考试后想开一节《把失分变成下一步行动》45分钟低焦虑主题班会，请按UbD设计互动环节",
        en: "Design a 45-min low-anxiety post-midterm UbD themed class meeting helping junior high students turn errors into action steps.",
      },
      {
        zh: "班级48人小组合作讨论时容易冷场或只有少数优生发言，请按班额换算帮我设计分层提问链与小组角色分工卡",
        en: "Design a 48-student classroom group-role structure and layered questioning chain to engage quiet students.",
      },
      {
        zh: "距离期末统测还有3周，帮班主任统筹语数英等各科作业时长红线，排定一份不挤占睡眠的班级跨周复习倒推表",
        en: "Coordinate a 3-week class final-exam countdown schedule respecting daily homework time caps and sleep guardrails.",
      },
    ],
    atomicSkills: [
      "xiaozhi-teach-lesson-planner",
      "xiaozhi-teach-classroom-coach",
      "xiaozhi-teach-review-planner",
      "xiaozhi-teach-student-analyzer",
      "xiaozhi-teach-assignment-designer",
      "xiaozhi-teach-exam-designer",
    ],
  },
];

// ==================== README 生成（符合公约 2.3.2 & 2.5.3 的同系列学段/付费客观对照表） ====================

function buildExpertReadme(spec, prunedRefCount) {
  const stageBadge =
    spec.stageMode === "primary_upper"
      ? "小学五六年级家长伴学专席（已物理剥离初高中超纲文件）"
      : spec.stageMode === "junior"
        ? "初中七至九年级课标专席（已物理剥离高中与小学专卷）"
        : spec.stageMode === "senior"
          ? "高中必修+选择性必修专席（完整搭载高中合格考与等级考专卷）"
          : "中小学校内教师学科备课专席（纯校内教研，零私教营销干扰）";

  return `# ${spec.displayName.zh}（${spec.displayName.en}）

> **身份对标**：${spec.profession.zh} ｜ **分类**：教育学习（\`15-Education\`） ｜ **版本**：\`v${spec.version}\`  
> **学段纯净度**：${stageBadge}${prunedRefCount > 0 ? `（本次构建已物理裁剪 ${prunedRefCount} 份非本学段参考专卷）` : ""}  
> **AI 互动声明**：本专家由人工智能驱动生成启发式追问与教研参考草稿，不替代学校课堂教学与教师人工审定；未满 14 周岁未成年人请在监护人或教师知情同意与陪伴下使用，连续使用满 2 小时请注意休息。

## 核心能力

${spec.displayDescription.zh}。

### 推荐快速提问（开箱即用）
1. 「${spec.quickPrompts[0].zh}」
2. 「${spec.quickPrompts[1].zh}」
3. 「${spec.quickPrompts[2].zh}」

---

## 同开发者分学段产品矩阵与进阶能力客观对照（按需选用）

以下资产均由同一开发者（**小智伴学**）研发维护。**20 款分学段/分学科免费专家永久开放完整单次会话启发与本地 Markdown 台账能力**；3 款付费专业版依托云端确定性微内核（\`错题记忆与学情统计引擎\` 连接器）提供跨周期抗遗忘算法与零误差测量验算服务：

| 产品层级 | 代表专家 / 连接器名称 | 收费模式 | 核心交付差异 |
| :--- | :--- | :---: | :--- |
| **学生免费单科入口** | 小高伴学(1) / 初中单科与科学(7) / 高中单科(7) | **免费** | 本学段课标锁定的苏格拉底分步追问、错因归因、费曼检验与本地 Markdown 错题本 |
| **初中备考进阶收口** | **中考错题抗遗忘与考情冲刺教练** | 按月订阅 | 新增 **FSRS-6 每日到期抗遗忘复练队列**、**数理化方程机器验算**、**中考考情细则** 与初高衔接诊断 |
| **高中备考进阶收口** | **高考错题抗遗忘与新高考考情教练** | 按月订阅 | 新增 **21 参数自适应记忆排期**、**含参多根方程与 42 物理量纲验算** 及 **新高考/HKDSE 评分细则** |
| **教师免费学科专席** | 语文/数学/英语/理化生与科学/历史地理老师(5) | **免费** | 本学科新课标核心素养课时教案、实验安全分组单、双向细目表与三层分层作业卡 |
| **教师考后统计收口** | **中小学班级成绩统计与试卷讲评专家** | 按月订阅/买断 | 对全班逐题得分表零误差计算 **信度 Cronbach α / 难度 P / 区分度 D** 并直出 45 分钟靶向讲评教案 |
| **连接器算力底座** | **错题记忆与学情统计引擎**（\`k12-learning-kernel\`） | 免费连接+配额 | 提供 17 个零幻觉确定性教育测量、符号验算与记忆排期算子的远程 MCP 服务底座 |

---

## 隐私保护与数据控制

- **最小化原则**：不收集、不落盘真实姓名、手机号、身份证号、家庭住址或学校班级敏感信息。
- **完全本地可控**：在工作区生成的 Markdown 错题本、笔记或教案文件完全归用户本地所有，可随时查看、修改、导出或删除。
`;
}

// ==================== 1-Hop 原子技能复制、跨学段参考库物理裁剪与打包校验 ====================

const DEV_SKIP_EXT = /\.(js|mjs|cjs|py|bak)$/i;
const CONTRACT_SCOPE_RE = /^  contract_scope:\s*\{.*\}\s*$/m;
const INTERNAL_REF_RE =
  /(?<![A-Za-z0-9_/-])((?:\.\/)?(?:shared|references|schemas|skills|subskills|avatars|agents)\/[A-Za-z0-9_./-]+\.(?:md|json|png|svg|ya?ml))/g;

function rewritePrunedRefsInMarkdown(text, prunedRefNames, prunedSharedNames) {
  let out = text;
  for (const fn of prunedRefNames) {
    const esc = fn.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    out = out.replace(new RegExp(`references/${esc}`, "g"), `（本学段专包已裁剪非本学段专卷 ${fn}）`);
  }
  for (const fn of prunedSharedNames) {
    const esc = fn.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    out = out.replace(new RegExp(`shared/${esc}`, "g"), `（本学段专包已裁剪非本学段专卷 ${fn}）`);
  }
  return out;
}

function copyAtomicSkillWithStagePruning(srcSkillDir, dstSkillDir, sharedPoolDir, stageMode) {
  mkdirSync(dstSkillDir, { recursive: true });
  const prunedRefFiles = [];
  const prunedSharedFiles = [];

  // 1. 汇聚子技能下所有非私教 shared/*.{md,json} 到顶层 sharedPoolDir（解决 WorkBuddy 质量检测「内置文件缺失」）
  const shSrc = join(srcSkillDir, "shared");
  if (existsSync(shSrc) && statSync(shSrc).isDirectory()) {
    for (const shEntry of readdirSync(shSrc, { withFileTypes: true })) {
      if (!shEntry.isFile() || DEV_SKIP_EXT.test(shEntry.name)) continue;
      if (shEntry.name === "off-campus-training.md" || shEntry.name === "solo-tutor-workspace.schema.json") continue;
      if (shouldPruneReferenceFile(stageMode, shEntry.name)) {
        prunedSharedFiles.push(shEntry.name);
        continue;
      }
      const dstSh = join(sharedPoolDir, shEntry.name);
      if (!existsSync(dstSh)) cpSync(join(shSrc, shEntry.name), dstSh);
    }
  }

  // 2. 复制并按学段物理裁剪 references/
  const refsSrc = join(srcSkillDir, "references");
  const keptMdRefPaths = [];
  if (existsSync(refsSrc) && statSync(refsSrc).isDirectory()) {
    const refsDst = join(dstSkillDir, "references");
    mkdirSync(refsDst, { recursive: true });
    for (const refEntry of readdirSync(refsSrc, { withFileTypes: true })) {
      if (!refEntry.isFile() || DEV_SKIP_EXT.test(refEntry.name)) continue;
      if (shouldPruneReferenceFile(stageMode, refEntry.name)) {
        prunedRefFiles.push(refEntry.name);
        continue;
      }
      const dstRef = join(refsDst, refEntry.name);
      cpSync(join(refsSrc, refEntry.name), dstRef);
      if (refEntry.name.endsWith(".md")) keptMdRefPaths.push(dstRef);
    }
  }

  // 3. 对保留下来的 references/*.md 也同步清理已被裁剪的跨学段路径引用，防止二级引用被判缺失
  if (prunedRefFiles.length || prunedSharedFiles.length) {
    for (const mdPath of keptMdRefPaths) {
      const orig = readFileSync(mdPath, "utf-8");
      const next = rewritePrunedRefsInMarkdown(orig, prunedRefFiles, prunedSharedFiles);
      if (next !== orig) writeFileSync(mdPath, next, "utf-8");
    }
  }

  // 4. 复制 SKILL.md 与其余生产资产
  for (const entry of readdirSync(srcSkillDir, { withFileTypes: true })) {
    if (["references", "shared", "examples", "evals", "node_modules", "__pycache__", ".DS_Store"].includes(entry.name)) {
      continue;
    }
    const srcEntry = join(srcSkillDir, entry.name);
    if (entry.isDirectory()) {
      cpSync(srcEntry, join(dstSkillDir, entry.name), {
        recursive: true,
        filter: (p) => {
          const n = basename(p);
          if ([".DS_Store", "__pycache__", "examples", "evals"].includes(n)) return false;
          if (DEV_SKIP_EXT.test(n) || /\.test\.|\.spec\./.test(n)) return false;
          return true;
        },
      });
    } else if (entry.isFile() && !DEV_SKIP_EXT.test(entry.name) && !/\.test\.|\.spec\./.test(entry.name)) {
      if (entry.name === "SKILL.md") {
        let cleaned = readFileSync(srcEntry, "utf-8")
          .replace(CONTRACT_SCOPE_RE, "")
          .replace(
            /高中的测评先问清四件事，再进第三节的流程：/g,
            "高中的测评若老师已给出学科与考查章节，**首轮直接产出含核心素养、学业质量水平与预设用时的双向细目表初稿**，并在末尾用一行轻问确认以下四项口径（老师已说明的直接按说明办，不阻断首轮出稿）："
          )
          .replace(/\n{3,}/g, "\n\n");
        cleaned = rewritePrunedRefsInMarkdown(cleaned, prunedRefFiles, prunedSharedFiles);
        writeFileSync(join(dstSkillDir, "SKILL.md"), cleaned, "utf-8");
      } else {
        cpSync(srcEntry, join(dstSkillDir, entry.name));
      }
    }
  }

  return [...prunedRefFiles, ...prunedSharedFiles];
}

export function countChineseChars(str) {
  return (String(str || "").match(/[\u4e00-\u9fff]/g) || []).length;
}

export function validateExpertPackage(pkgDir, { repoRoot = REPO_ROOT } = {}) {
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
  if (plugin.expertType !== "agent") {
    errors.push(`plugin.expertType 应为 "agent"，实际为 "${plugin.expertType}"`);
  }
  if (plugin.categoryId !== "15-Education") {
    errors.push(`plugin.categoryId 应为 "15-Education"，实际为 "${plugin.categoryId}"`);
  }
  const dispZh = plugin.displayName?.zh || "";
  if (dispZh.includes("小智")) {
    errors.push(`displayName.zh ("${dispZh}") 应使用去私有品牌化的学段/学科搜索通用名`);
  }
  if ([...dispZh].length > 15 || [...dispZh].length < 2) {
    errors.push(`displayName.zh ("${dispZh}") 长度须严格 <= 15 字（当前 ${[...dispZh].length} 字，WorkBuddy 开放平台硬上限）`);
  }

  const descZh = plugin.displayDescription?.zh || "";
  const zhHanCount = countChineseChars(descZh);
  const totalCharCount = [...descZh].length;
  if (zhHanCount < 40 || zhHanCount > 50 || totalCharCount < 40 || totalCharCount > 50) {
    errors.push(`displayDescription.zh 字数须严格落在 40-50 区间（当前纯汉字=${zhHanCount}，总字数=${totalCharCount}）："${descZh}"`);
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
    errors.push(`defaultInitPrompt 必须与 quickPrompts[0] 的中英文完全一致`);
  }

  // 校验所有声明的 skills 路径均真实存在 SKILL.md
  if (!Array.isArray(plugin.skills) || plugin.skills.length === 0) {
    errors.push(`plugin.skills 不能为空`);
  } else {
    for (const skRel of plugin.skills) {
      if (!existsSync(join(pkgDir, skRel, "SKILL.md"))) {
        errors.push(`声明的技能目录缺少 SKILL.md: ${skRel}`);
      }
    }
  }

  // 校验头像 PNG 魔数、512x512 尺寸与 <= 500KB 体积
  const avatarPath = join(pkgDir, plugin.avatar || "");
  if (!existsSync(avatarPath)) {
    errors.push(`头像文件不存在: ${plugin.avatar}`);
  } else {
    const buf = readFileSync(avatarPath);
    if (buf.length > 500 * 1024) errors.push(`头像超过 500KB 上限 (${buf.length} bytes)`);
    const pngSig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
    if (buf.length < 24 || !buf.subarray(0, 8).equals(pngSig)) {
      errors.push(`头像不是有效的 PNG 文件`);
    } else {
      const w = buf.readUInt32BE(16);
      const h = buf.readUInt32BE(20);
      if (w !== 512 || h !== 512) errors.push(`头像尺寸必须为 512x512 px，实际为 ${w}x${h}`);
    }
  }

  // 校验 Agent 定义文件（且不可自行声明 tools 字段）
  const expectedAgentRel = `./agents/${plugin.agentName}.md`;
  if (!Array.isArray(plugin.agents) || !plugin.agents.includes(expectedAgentRel)) {
    errors.push(`agents 列表必须包含 "${expectedAgentRel}"`);
  }
  const agentFile = join(pkgDir, "agents", `${plugin.agentName}.md`);
  if (!existsSync(agentFile)) {
    errors.push(`缺少 Agent 定义文件: agents/${plugin.agentName}.md`);
  } else {
    const rawAgent = readFileSync(agentFile, "utf-8");
    const endIdx = rawAgent.indexOf("\n---", 4);
    const fm = endIdx !== -1 ? rawAgent.slice(0, endIdx) : "";
    if (/^tools\s*:/m.test(fm)) {
      errors.push(`Agent frontmatter 不可自行添加 tools 字段（WorkBuddy 系统统一分配工具权限）`);
    }
    if (!new RegExp(`^name:\\s*${plugin.agentName}\\s*$`, "m").test(fm)) {
      errors.push(`Agent frontmatter name 必须与 agentName ("${plugin.agentName}") 一致`);
    }
  }

  // 校验净室文件树、零私教包泄露与审核风险触发句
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
        errors.push(`发现禁止打入专家包的目录或系统残留: ${rel}`);
        continue;
      }
      if (FORBIDDEN_SOLO_SKILLS.some((bad) => rel.includes(bad))) {
        errors.push(`公开专家包严禁混入独立教师私教课消资产: ${rel}`);
      }
      if (e.isDirectory()) {
        walk(full);
      } else {
        fileCount++;
        totalBytes += statSync(full).size;
        if (DEV_SKIP_EXT.test(e.name) || /\.test\.|\.spec\./.test(e.name)) {
          errors.push(`专家包混入开发脚本或单测文件: ${rel}`);
        }
        if (/\.(md|json)$/i.test(e.name)) mdAndJsonRelFiles.push(rel);
      }
    }
  })(pkgDir);

  // 校验包内所有 Markdown 引用的内置相对文件（shared/... / references/... / skills/... / avatars/...）100% 物理存在
  for (const rel of mdAndJsonRelFiles) {
    if (!rel.endsWith(".md")) continue;
    const fullMd = join(pkgDir, rel);
    const txt = readFileSync(fullMd, "utf-8");
    const relParts = rel.split("/");
    const skillContainerDir =
      relParts[0] === "skills" && relParts.length >= 2 ? join(pkgDir, "skills", relParts[1]) : dirname(fullMd);

    for (const m of txt.matchAll(INTERNAL_REF_RE)) {
      const refPath = m[1].replace(/^\.\//, "");
      if (refPath.includes("<") || refPath.includes("*") || refPath.includes("{")) continue;
      // shared/platform-conventions.md 等开发文档内举例引用其它未内置示例目录时，若非本包技能路径则按根/技能目录双路核验
      if (
        !existsSync(join(pkgDir, refPath)) &&
        !existsSync(join(skillContainerDir, refPath)) &&
        !existsSync(join(dirname(fullMd), refPath))
      ) {
        errors.push(`内置文件缺失（WorkBuddy 质量检测红线）：[${rel}] 引用了不存在的包内文件 "${refPath}"`);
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
  }

  return { ok: errors.length === 0, errors, fileCount, totalBytes };
}

function zipExpertDirWithPython(srcDir, zipPath) {
  const py = findPython();
  if (!py) throw new Error("需要 Python 3 以打包跨平台正斜杠专家插件 ZIP");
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

export function buildWorkBuddyFreeExperts({
  repoRoot = REPO_ROOT,
  outRoot = join(REPO_ROOT, ".dist", "workbuddy", "experts"),
  writeZip = true,
} = {}) {
  const atomicDirs = discoverAtomicSkillDirs(repoRoot);
  const skillSummaries = new Map();
  for (const [skName, info] of atomicDirs.entries()) {
    skillSummaries.set(skName, extractSkillOneLineSummary(join(info.dir, "SKILL.md")));
  }
  const repoVer = readFileSync(join(repoRoot, "VERSION"), "utf-8").trim();
  const defaultExpertVer = process.env.WORKBUDDY_EXPERT_VERSION || "3.0.6";

  rmSync(outRoot, { recursive: true, force: true });
  mkdirSync(outRoot, { recursive: true });

  const avatarHashes = new Set();
  const results = [];

  for (const rawSpec of FREE_EXPERT_SPECS) {
    const expertVer = rawSpec.version || defaultExpertVer;
    const spec = {
      ...rawSpec,
      version: expertVer,
      author: COMMON_AUTHOR,
      license: "MIT",
      categoryId: "15-Education",
      defaultInitPrompt: rawSpec.quickPrompts[0],
    };

    const pkgDir = join(outRoot, spec.name);
    mkdirSync(join(pkgDir, ".codebuddy-plugin"), { recursive: true });
    mkdirSync(join(pkgDir, "avatars"), { recursive: true });
    mkdirSync(join(pkgDir, "agents"), { recursive: true });
    mkdirSync(join(pkgDir, "skills"), { recursive: true });
    const sharedPoolDir = join(pkgDir, "shared");
    mkdirSync(sharedPoolDir, { recursive: true });

    // 1. 复制公共 shared/ 核心约定与协议文件（剔除校外培训 off-campus-training.md）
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

    // 2. 1-Hop 挂载指定原子技能、收集全部被引用 shared/*.{md,json} 并执行物理级跨学段参考专卷裁剪
    const prunedRefs = [];
    for (const skName of spec.atomicSkills) {
      const skInfo = atomicDirs.get(skName);
      if (!skInfo) throw new Error(`专家 [${spec.name}] 引用了不存在或被禁用的原子技能: ${skName}`);
      const pruned = copyAtomicSkillWithStagePruning(
        skInfo.dir,
        join(pkgDir, "skills", skName),
        sharedPoolDir,
        spec.stageMode
      );
      prunedRefs.push(...pruned);
    }

    // 3. 生成学段×学科器物原创头像并强制校验 20 款 SHA-256 零重复（公约 2.2.2）
    const pngBuf = renderDistinctExpertAvatarPng(spec.avatarTheme);
    const pngHash = createHash("sha256").update(pngBuf).digest("hex");
    if (avatarHashes.has(pngHash)) {
      throw new Error(`违反公约 2.2.2：专家 [${spec.name}] 复用了已存在的头像哈希 (${pngHash})`);
    }
    avatarHashes.add(pngHash);
    writeFileSync(join(pkgDir, "avatars", "expert.png"), pngBuf);

    // 4. 写入 Agent 定义文件与 README
    const agentMd =
      spec.stageMode === "teacher"
        ? buildTeacherAgentMarkdown(spec, skillSummaries)
        : buildStudentAgentMarkdown(spec, skillSummaries);
    writeFileSync(join(pkgDir, "agents", `${spec.name}.md`), agentMd, "utf-8");
    writeFileSync(join(pkgDir, "README.md"), buildExpertReadme(spec, prunedRefs.length), "utf-8");

    // 5. 写入 .codebuddy-plugin/plugin.json
    const pluginJson = {
      name: spec.name,
      version: expertVer,
      description: spec.description,
      author: spec.author,
      license: spec.license,
      agents: [`./agents/${spec.name}.md`],
      skills: spec.atomicSkills.map((sk) => `./skills/${sk}`),
      expertType: "agent",
      agentName: spec.name,
      displayName: spec.displayName,
      profession: spec.profession,
      displayDescription: spec.displayDescription,
      avatar: "avatars/expert.png",
      categoryId: spec.categoryId,
      defaultInitPrompt: spec.defaultInitPrompt,
      plugin: spec.name,
      tags: spec.tags,
      quickPrompts: spec.quickPrompts,
    };
    writeFileSync(join(pkgDir, ".codebuddy-plugin", "plugin.json"), JSON.stringify(pluginJson, null, 2) + "\n", "utf-8");

    const check = validateExpertPackage(pkgDir, { repoRoot });
    if (!check.ok) {
      throw new Error(`专家包 ${spec.name} 规范校验失败:\n  - ${check.errors.join("\n  - ")}`);
    }

    let zipPath = null;
    let zipBytes = 0;
    if (writeZip) {
      zipPath = join(outRoot, `${spec.name}.zip`);
      zipExpertDirWithPython(pkgDir, zipPath);
      zipBytes = statSync(zipPath).size;
    }

    results.push({
      name: spec.name,
      wave: spec.wave,
      stageMode: spec.stageMode,
      displayNameZh: spec.displayName.zh,
      version: expertVer,
      atomicSkillCount: spec.atomicSkills.length,
      prunedReferenceCount: prunedRefs.length,
      avatarSha256: pngHash.slice(0, 16),
      files: check.fileCount,
      uncompressedMB: Number((check.totalBytes / 1024 / 1024).toFixed(2)),
      zipPath,
      zipKB: Number((zipBytes / 1024).toFixed(1)),
    });
  }

  // 6. 输出五波次滚动提审清单 wave-manifest.json
  const waveManifest = {
    schemaVersion: "4.0.0",
    repoVersion: repoVer,
    version: defaultExpertVer,
    totalFreeExperts: results.length,
    waves: [1, 2, 3, 4, 5].map((w) => ({
      wave: w,
      experts: results
        .filter((r) => r.wave === w)
        .map((r) => ({
          name: r.name,
          displayNameZh: r.displayNameZh,
          stageMode: r.stageMode,
          atomicSkillCount: r.atomicSkillCount,
          prunedReferenceCount: r.prunedReferenceCount,
          zipKB: r.zipKB,
        })),
    })),
  };
  writeFileSync(join(outRoot, "wave-manifest.json"), JSON.stringify(waveManifest, null, 2) + "\n", "utf-8");

  return results;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const checkOnly = process.argv.includes("--check");
  const outIdx = process.argv.indexOf("--out-dir");
  const outRoot =
    outIdx !== -1 && process.argv[outIdx + 1]
      ? resolve(process.argv[outIdx + 1])
      : join(REPO_ROOT, ".dist", "workbuddy", "experts");
  const res = buildWorkBuddyFreeExperts({ outRoot, writeZip: !checkOnly });
  for (const r of res) {
    console.log(
      `✅ [Wave ${r.wave}][${r.stageMode}] ${r.name}「${r.displayNameZh}」v${r.version}: ` +
        `${r.atomicSkillCount} 技能, 物理裁剪 ${r.prunedReferenceCount} 份跨学段专卷, ${r.files} 文件 (${r.uncompressedMB} MB)` +
        (r.zipPath ? ` -> ZIP ${r.zipKB} KB` : "")
    );
  }
}
