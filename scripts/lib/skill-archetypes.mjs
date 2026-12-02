// 全库 87 个技能的七大 MECE 行为原型（Archetypes：16+11+13+10+18+10+9 = 87）唯一权威映射与测试宪章下限定义
export const SKILL_ARCHETYPES = {
  A1: {
    id: "A1",
    name: "苏格拉底解题教练",
    minRoutableCases: 4,
    minTriggerCases: 2,
    minNoTriggerCases: 2,
    skills: [
      "xiaozhi-math-problem-solving-coach",
      "xiaozhi-math-word-problem-coach",
      "xiaozhi-math-gradient-trainer",
      "xiaozhi-physics-problem-coach",
      "xiaozhi-physics-modeling-coach",
      "xiaozhi-physics-lab-coach",
      "xiaozhi-chemistry-problem-coach",
      "xiaozhi-chemistry-lab-coach",
      "xiaozhi-chemistry-notation-coach",
      "xiaozhi-biology-genetics-coach",
      "xiaozhi-biology-inquiry-coach",
      "xiaozhi-biology-chart-reader",
      "xiaozhi-history-essay-coach",
      "xiaozhi-geography-causal-chain",
      "xiaozhi-openbook-coach",
      "xiaozhi-cross-subject-detective",
    ],
  },
  A2: {
    id: "A2",
    name: "错因诊断与语篇追踪中枢",
    minRoutableCases: 5,
    minTriggerCases: 2,
    minNoTriggerCases: 2,
    skills: [
      "xiaozhi-correction-notebook",
      "xiaozhi-math-error-dna",
      "xiaozhi-physics-error-dna",
      "xiaozhi-chemistry-error-dna",
      "xiaozhi-biology-error-dna",
      "xiaozhi-chinese-reading-decoder",
      "xiaozhi-chinese-grammar-tracker",
      "xiaozhi-english-reading-decoder",
      "xiaozhi-english-grammar-coach",
      "xiaozhi-history-source-analyzer",
      "xiaozhi-geography-map-reader",
    ],
  },
  A3: {
    id: "A3",
    name: "概念直觉与读写听说工坊",
    minRoutableCases: 4,
    minTriggerCases: 2,
    minNoTriggerCases: 2,
    skills: [
      "xiaozhi-math-concept-explainer",
      "xiaozhi-physics-concept-intuition",
      "xiaozhi-chemistry-micro-visualizer",
      "xiaozhi-biology-concept-network",
      "xiaozhi-history-timeline-builder",
      "xiaozhi-geography-region-builder",
      "xiaozhi-chinese-writing-coach",
      "xiaozhi-chinese-classical-revival",
      "xiaozhi-chinese-material-library",
      "xiaozhi-english-writing-coach",
      "xiaozhi-english-speaking-coach",
      "xiaozhi-english-listening-trainer",
      "xiaozhi-english-vocabulary-dna",
    ],
  },
  A4: {
    id: "A4",
    name: "总控路由与元认知管家",
    minRoutableCases: 6,
    minTriggerCases: 2,
    minNoTriggerCases: 2,
    skills: [
      "xiaozhi-skill-coordinator",
      "xiaozhi-learning-dna",
      "xiaozhi-learning-plan",
      "xiaozhi-weekly-review",
      "xiaozhi-im-reminder",
      "xiaozhi-time-focus-coach",
      "xiaozhi-feynman-learning",
      "xiaozhi-cornell-notes",
      "xiaozhi-interest-explorer",
      "xiaozhi-bridge-planner",
    ],
  },
  A5: {
    id: "A5",
    name: "教师新课标备课与讲评引导",
    minRoutableCases: 4,
    minTriggerCases: 2,
    minNoTriggerCases: 2,
    skills: [
      "xiaozhi-teach-lesson-planner",
      "xiaozhi-teach-chinese-lesson-planner",
      "xiaozhi-teach-english-lesson-planner",
      "xiaozhi-teach-math-lesson-planner",
      "xiaozhi-teach-physics-lesson-planner",
      "xiaozhi-teach-chemistry-lesson-planner",
      "xiaozhi-teach-biology-lesson-planner",
      "xiaozhi-teach-history-lesson-planner",
      "xiaozhi-teach-geography-lesson-planner",
      "xiaozhi-teach-classroom-coach",
      "xiaozhi-teach-chinese-classical-guide",
      "xiaozhi-teach-chinese-reading-guide",
      "xiaozhi-teach-chinese-writing-guide",
      "xiaozhi-teach-physics-experiment-coach",
      "xiaozhi-teach-physics-problem-guide",
      "xiaozhi-teach-chemistry-lab-guide",
      "xiaozhi-teach-chemistry-notation-drill",
      "xiaozhi-teach-history-assessment-guide",
    ],
  },
  A6: {
    id: "A6",
    name: "教师命题组卷与学情测量分析",
    minRoutableCases: 4,
    minTriggerCases: 2,
    minNoTriggerCases: 2,
    skills: [
      "xiaozhi-teach-student-analyzer",
      "xiaozhi-teach-exam-designer",
      "xiaozhi-teach-math-exam-designer",
      "xiaozhi-teach-math-error-analyzer",
      "xiaozhi-teach-english-assessment",
      "xiaozhi-teach-english-listening-designer",
      "xiaozhi-teach-english-speaking-designer",
      "xiaozhi-teach-assignment-designer",
      "xiaozhi-teach-review-planner",
      "xiaozhi-teach-bio-geo-review-planner",
    ],
  },
  A7: {
    id: "A7",
    name: "独立私教运营与开发元工具",
    minRoutableCases: 4,
    minTriggerCases: 2,
    minNoTriggerCases: 2,
    skills: [
      "xiaozhi-teach-homework-tracker",
      "xiaozhi-teach-lesson-log",
      "xiaozhi-teach-parent-communication",
      "xiaozhi-teach-renewal-report",
      "xiaozhi-teach-resource-library",
      "xiaozhi-teach-schedule-manager",
      "xiaozhi-teach-solo-dashboard",
      "xiaozhi-teach-student-intake",
      "xiaozhi-skill-creator",
    ],
  },
};

const SKILL_TO_ARCHETYPE = new Map();
for (const arch of Object.values(SKILL_ARCHETYPES)) {
  for (const sk of arch.skills) {
    if (SKILL_TO_ARCHETYPE.has(sk)) {
      throw new Error(`技能 ${sk} 在 SKILL_ARCHETYPES 中重复归类`);
    }
    SKILL_TO_ARCHETYPE.set(sk, arch);
  }
}

export function getSkillArchetype(skillName) {
  return SKILL_TO_ARCHETYPE.get(skillName) || null;
}

export function listAllArchetypeSkills() {
  return [...SKILL_TO_ARCHETYPE.keys()];
}
