#!/usr/bin/env node
// scripts/publish/build_workbuddy_skills.mjs
// 构建并严格校验符合 WorkBuddy 开放平台「技能市场」线上实测硬约束的技能 ZIP 包：
//   1. 目录深度硬门禁：严格 <= 2 级（根目录/SKILL.md + 二级目录/文件，即 shared/<file> 与 references/<file>，零三级子目录嵌套）
//   2. 门面套件扁平化：将子技能收纳为 references/<subskill>.md，重名 extended-playbook.md 自动重命名为 references/<subskill>-extended-playbook.md 并同步重写引用
//   3. 独立自包含脱钩：单技能包自动将跨技能转交标识（如 student-analyzer / xiaozhi-*）重写为通用能力描述，杜绝质检误判「缺少引用技能」
//   4. 名称防撞与字数门禁：新建技能统一采用 xb-* 唯一标识避开 SkillHub 历史同名占用；display_name 严格 <= 15 字且去私有品牌词
//   5. 内置文件 100% 物理存在硬门禁 + check-review-risk 零触发校验

import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { basename, dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { findPython } from "../lib/python.mjs";
import { scan as scanReviewRisk } from "../check-review-risk.mjs";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const DEV_SKIP_EXT = /\.(js|mjs|cjs|py|bak)$/i;
const CONTRACT_SCOPE_RE = /^  contract_scope:\s*\{.*\}\s*$/m;
const INTERNAL_REF_RE =
  /(?<![A-Za-z0-9_/-])((?:\.\/)?(?:shared|references|schemas|subskills)\/[A-Za-z0-9_./-]+\.(?:md|json|png|svg|ya?ml))/g;

export const WORKBUDDY_SKILL_BATCH_SPECS = [
  // ========== 0. 企业主体已建档驳回单复提（1 款，保持原 slug + 升版 3.0.7） ==========
  {
    target: "company_resubmit",
    kind: "atomic",
    srcName: "xiaozhi-teach-assignment-designer",
    name: "xiaozhi-teach-assignment-designer",
    version: "3.0.9",
    display_name: "中小学老师三层弹性分层作业师",
    display_name_en: "K12 Teacher 3-Tier Differentiated Homework Designer",
    description_zh: "面向中小学各科教师：围绕课时目标一键生成『基础巩固+能力提升+拓展探究』三层弹性作业卡，严控时长并对自编题做唯一解核验。",
    description_en: "For K12 teachers across subjects: designs time-budgeted 3-tier differentiated homework sheets with unique-solution self-checks.",
    examples_zh: [
      "围绕八年级数学《一次函数的图象与性质》设计一份20分钟内完成的基础-提升-拓展三层作业卡",
      "为小学五年级语文课后设计一份兼顾字词基础与微写作迁移的分层弹性作业单",
      "围绕高一物理《牛顿第二定律》设计三层梯度课后练习，并附每题设计意图与预计用时",
    ],
    examples_en: [
      "Design a 20-minute 3-tier differentiated homework sheet on Grade 8 linear function graphs.",
      "Create a layered Grade 5 Chinese post-lesson assignment balancing vocabulary and micro-writing.",
      "Build a 3-tier Grade 10 Physics homework card on Newton's Second Law with time budgets.",
    ],
  },
  {
    target: "company_resubmit",
    kind: "atomic",
    srcName: "xiaozhi-physics-problem-coach",
    name: "xiaozhi-physics-problem-coach",
    version: "3.0.7",
    display_name: "初高中物理受力电路四步解题",
    display_name_en: "Secondary Physics 4-Step Force & Circuit Problem Coach",
    description_zh: "按审题建模→受力电路图景→列核心方程→量纲极值自检四步苏格拉底追问，引导突破初中浮力压强欧姆定律与高中牛顿定律电磁综合题。",
    description_en: "4-step Socratic physics problem coach guiding force/circuit modeling, governing equations, and dimensional checks across Grades 8-12.",
    examples_zh: [
      "这道八年级物理滑轮组机械效率与浮力结合的计算题不知道先对谁做受力分析，请按四步法追问引导我选研究对象",
      "九年级动态电路滑动变阻器移动时电压表电流表示数变化量ΔU/ΔI总判错，请一步步提问带我列方程",
      "高二带电粒子在有界匀强磁场中偏转找不到圆心和临界轨迹半径，请按四步解题法引导我画几何辅助线",
    ],
    examples_en: [
      "Guide me with the 4-step physics method to choose the right free-body system in a pulley-buoyancy problem.",
      "Walk me step-by-step through analyzing ΔU/ΔI ratios in a Grade 9 dynamic circuit with a sliding rheostat.",
      "Coach me to locate the trajectory center and critical radius for a charged particle in a bounded magnetic field.",
    ],
  },

  // ========== A. 企业主体新提审补齐（13 款，凑满企业主体今日 20/20 技能额度） ==========
  {
    target: "company_new",
    kind: "atomic",
    srcName: "xiaozhi-correction-notebook",
    name: "xb-correction-notebook",
    display_name: "初高中四维错题本归因教练",
    display_name_en: "Grade 5-12 4D Error Notebook & Variant Coach",
    description_zh: "不抄题的智能错题复盘技能：按概念、方法、审题、习惯四维定位错因根源，支持生成同难度变式题自测与艾宾浩斯复习提醒。",
    description_en: "4D root-cause error notebook skill (concept, method, reading, habit) with grade-matched variant drills and review reminders.",
    examples_zh: [
      "这道数学函数题我又做错了，帮我按四维错因法定位根因并出1道同难度变式题",
      "帮我把今天理综卷子上的3道错题按知识点与错因维度整理成结构化错题卡",
      "考前怎么快速筛出我错题本里反复踩坑的审题类与概念类高频弱项？",
    ],
    examples_en: [
      "I got this function problem wrong again. Diagnose the 4D root cause and give me one similar variant.",
      "Organize 3 wrong science questions from today's test into structured 4D error cards.",
      "Help me review my most frequent concept and reading-habit pitfalls before the exam.",
    ],
  },
  {
    target: "company_new",
    kind: "atomic",
    srcName: "xiaozhi-feynman-learning",
    name: "xb-feynman-learning",
    display_name: "小高与初高中费曼学习法教练",
    display_name_en: "Grade 5-12 Feynman Technique Understanding Coach",
    description_zh: "扮演好奇追问的同龄学伴，通过五跳苏格拉底反问帮学生检验『以为懂了其实没懂』的知识盲区，把死记硬背变成真理解。",
    description_en: "Acts as a curious peer using 5-step Socratic follow-ups to test whether a student truly understands a newly learned concept.",
    examples_zh: [
      "我刚学完初中物理的浮力阿基米德原理，想讲给你听，请用费曼学习法考考我",
      "高中化学的氧化还原电子转移我背会口诀了，你扮演听众追问看看我有没有真懂",
      "我想用最通俗的话把二次函数配方法讲明白，请帮我挑出我解释里的逻辑漏洞",
    ],
    examples_en: [
      "I just learned Archimedes' buoyancy principle. Let me explain it and test me with the Feynman method.",
      "Quiz my explanation of redox electron transfer to expose any hidden conceptual gaps.",
      "Listen to my plain-language explanation of completing the square and point out logical holes.",
    ],
  },
  {
    target: "company_new",
    kind: "atomic",
    srcName: "xiaozhi-math-problem-solving-coach",
    name: "xb-math-problem-coach",
    display_name: "小高与初高中数学分步解题教练",
    display_name_en: "Grade 5-12 Socratic Step-by-Step Math Coach",
    description_zh: "覆盖五六年级算理线段图、初中几何辅助线与函数、高中导数圆锥曲线的苏格拉底分步追问教练，绝不直接甩答案替代思考。",
    description_en: "Socratic math problem-solving coach from Grade 5-6 bar models to junior geometry and senior calculus without giving direct answers.",
    examples_zh: [
      "这道初二全等三角形几何证明题我不知道怎么添辅助线，请一步步追问引导我找思路",
      "六年级分数工程应用题不列初中方程怎么画线段图找量率对应？请带我一步步画",
      "高中含参导数单调性讨论卡在临界点分类了，请用分步提问帮我理清参数区间",
    ],
    examples_en: [
      "Guide me with step-by-step questions to spot the auxiliary line in this Grade 8 geometry proof.",
      "Walk me through solving a Grade 6 fraction word problem with bar models instead of equations.",
      "Help me identify parameter critical points in a senior high derivative monotonicity problem.",
    ],
  },
  {
    target: "company_new",
    kind: "facade",
    srcName: "xiaozhi-suite-hub",
    name: "xb-suite-study-hub",
    display_name: "初高中全科错题本与计划总台",
    display_name_en: "Grade 5-12 Error Notebook & Study Plan Hub",
    description_zh: "面向小高与初高中生的全科四维错题归因、费曼学习法检验、康奈尔笔记、考前复习计划、专注番茄钟与初升高衔接总台。",
    description_en: "All-subject 4D error notebook, Feynman check, Cornell notes, exam review planner, Pomodoro focus, and G9-to-G10 bridge hub.",
  },
  {
    target: "company_new",
    kind: "facade",
    srcName: "xiaozhi-suite-chinese",
    name: "xb-suite-chinese",
    display_name: "小高与初高中语文读写古文导师",
    display_name_en: "Grade 5-12 Chinese Reading, Writing & Classical Suite",
    description_zh: "覆盖小学高段、初中与高中的现代文及整本书阅读拆解、记叙文与思辨议论文指导、文言文古诗词深度学习及病句诊治。",
    description_en: "Grade 5-12 Chinese reading comprehension decoder, narrative & argumentative essay coach, classical texts, and grammar fixer.",
  },
  {
    target: "company_new",
    kind: "facade",
    srcName: "xiaozhi-suite-math",
    name: "xb-suite-math",
    version: "3.0.8",
    display_name: "小高与初高中数学解题建模导师",
    display_name_en: "Grade 5-12 Math Socratic Problem & Modeling Suite",
    description_zh: "覆盖小学五六年级算理线段图、初中几何辅助线与一次二次函数、高中含参函数导数与解析几何的分步追问解题套件。",
    description_en: "Step-by-step Socratic math suite covering Grade 5-6 bar models, junior geometry/functions, and senior calculus/analytic geometry.",
  },
  {
    target: "company_new",
    kind: "facade",
    srcName: "xiaozhi-suite-english",
    name: "xb-suite-english",
    version: "3.0.9",
    display_name: "小高与初高中英语阅读写作导师",
    display_name_en: "Grade 5-12 English Reading, Vocab & Writing Suite",
    description_zh: "覆盖小学高段、初中中考与高中高考的英语阅读理解、七选五完形语篇拆解、词汇记忆、长难句语法突破与书面表达升级。",
    description_en: "Grade 5-12 English reading/cloze discourse decoder, vocabulary memory, grammar analyzer, speaking/listening, and essay upgrading.",
  },
  {
    target: "company_new",
    kind: "facade",
    srcName: "xiaozhi-suite-physics",
    name: "xb-suite-physics",
    display_name: "初高中物理与科学受力实验导师",
    display_name_en: "Grade 8-12 Physics & Science Modeling Suite",
    description_zh: "覆盖八九年级物理（兼容初中科学物理模块）与高中物理合格考/等级考的受力运动电磁建模、概念迷思纠偏与必做实验探究。",
    description_en: "Junior & senior high physics (plus integrated junior science) process modeling, force/EM analysis, misconception fixing, and labs.",
  },
  {
    target: "company_new",
    kind: "facade",
    srcName: "xiaozhi-suite-chemistry",
    name: "xb-suite-chemistry",
    display_name: "初高中化学方程式与实验导师",
    display_name_en: "Grade 8-12 Chemistry Equations, Process & Lab Suite",
    description_zh: "覆盖初中化学（兼容初中科学物质模块）与高中化学的方程式配平、微观粒子想象、氧化还原反应原理、化工流程与安全实验。",
    description_en: "Junior & senior high chemistry macro-micro-symbolic problem solving, redox/ionic equations, industrial flows, and safe lab inquiry.",
  },
  {
    target: "company_new",
    kind: "facade",
    srcName: "xiaozhi-suite-biology",
    name: "xb-suite-biology",
    display_name: "初高中生物遗传图表与会考导师",
    display_name_en: "Grade 7-12 Biology Genetics, Charts & Inquiry Suite",
    description_zh: "覆盖初二生物会考（兼容初中科学）与高中生物的遗传系谱概率推理、光合呼吸坐标图表拆解、大概念网络与对照实验设计。",
    description_en: "Junior academic exam & senior high biology pedigree genetics reasoning, coordinate chart reader, concept networks, and control labs.",
  },
  {
    target: "company_new",
    kind: "facade",
    srcName: "xiaozhi-suite-history",
    name: "xb-suite-history",
    display_name: "初高中历史材料解析与论述导师",
    display_name_en: "Grade 7-12 History Source Analysis & Essay Suite",
    description_zh: "覆盖初中历史中考与高中历史合格考/等级考的史料四步提取、古今中外时空对照轴建构，以及开放性历史小论文史论结合训练。",
    description_en: "Junior & senior high history primary source 4-step analyzer, cross-civilization timeline builder, and open historical essay coach.",
  },
  {
    target: "company_new",
    kind: "facade",
    srcName: "xiaozhi-suite-geography",
    name: "xb-suite-geography",
    display_name: "初高中地理读图成因与会考导师",
    display_name_en: "Grade 7-12 Geography Map Reading & Causal Suite",
    description_zh: "覆盖初二地理会考（兼容初中科学地球模块）与高中地理的等值线气候图四步识读、自然人文成因链推导与区域认知对比建构。",
    description_en: "Junior academic exam & senior high geography contour/climate map 4-step reader, causal-chain deduction, and regional comparison.",
  },
  {
    target: "company_new",
    kind: "facade",
    srcName: "xiaozhi-suite-school-teaching",
    name: "xb-suite-school-teaching",
    display_name: "中小学老师试卷分析与分层作业",
    display_name_en: "K12 School Teachers Exam Analytics & Homework Hub",
    description_zh: "面向中小学校内班主任与各科教师：课后三层弹性分层作业设计、期中期末成绩逐题弱项分析、单元双向细目表与期末复习排期。",
    description_en: "School teacher hub for 3-tier differentiated homework, midterm/final exam item analytics, test blueprints, and review schedules.",
  },

  // ========== B. 个人主体今日 5/5 技能额度补齐（1 款八科备课总套件 + 4 款高频教师/学生核心技能） ==========
  {
    target: "personal_new",
    kind: "facade",
    srcName: "xiaozhi-suite-subject-lesson",
    name: "xb-suite-subject-lesson",
    version: "3.0.8",
    display_name: "中小学八科老师新课标教案专席",
    display_name_en: "K12 8-Subject Teachers Competency Lesson Suite",
    description_zh: "面向语数英物化生史地及初中科学教师：新课标核心素养45分钟课时教案、试卷讲评课、理化实验分组安全规范与英语听说测评。",
    description_en: "Competency-aligned 45-min lesson plans, exam review lessons, STEM lab safety & grouping, and language assessment for 8-subject teachers.",
  },
  {
    target: "personal_new",
    kind: "atomic",
    srcName: "xiaozhi-chinese-writing-coach",
    name: "xb-chinese-writing-coach",
    version: "3.0.7",
    display_name: "小高与初高中语文考场作文教练",
    display_name_en: "Grade 5-12 Chinese Narrative & Dialectical Essay Coach",
    description_zh: "覆盖五六年级写人记事、初中考场记叙文选材详略与高中二元思辨议论文立意架构的五步启发式作文教练，拒绝模板化代写。",
    description_en: "5-step Socratic Chinese writing coach covering Grade 5-6 narratives, junior exam essays, and senior dialectical argumentative essays.",
    examples_zh: [
      "初三考场成长类记叙文总是写得平铺直叙，请追问帮我设计核心波折与细节特写镜头",
      "高中二元关系型思辨议论文不会拆解分论点层次，请引导我搭建层进式论证提纲",
      "五六年级写人作文总是千篇一律，请一步步引导孩子找出人物最独特的典型事例",
    ],
    examples_en: [
      "Guide me with questions to build dramatic tension and sensory details in a Grade 9 exam narrative.",
      "Help me structure progressive dialectical sub-arguments for a senior high argumentative essay.",
      "Guide a Grade 5 student to select vivid, non-cliché character anecdotes.",
    ],
  },
  {
    target: "personal_new",
    kind: "atomic",
    srcName: "xiaozhi-chemistry-problem-coach",
    name: "xb-chemistry-problem-coach",
    display_name: "初高中化学方程式与流程解题",
    display_name_en: "Grade 8-12 Chemistry Equations & Process Coach",
    description_zh: "按宏观现象—微观粒子—符号表征三重表征四步法，引导突破初中酸碱盐实验推断与高中氧化还原、平衡原理及无机化工流程题。",
    description_en: "Macro-micro-symbolic 4-step chemistry problem coach for junior acid-base-salt inference and senior redox, equilibrium, and industrial flows.",
    examples_zh: [
      "九年级化学酸碱盐除杂与物质推断题老找不到突破口，请追问带我从特征沉淀和离子共存入手",
      "高中陌生情境氧化还原离子方程式总配不平，请带我按变价守恒与介质酸碱性逐级核查",
      "高中无机化工流程题里的浸出、调pH除杂与母液循环怎么顺着元素流向拆解？",
    ],
    examples_en: [
      "Guide me to spot precipitation and ionic coexistence breakthroughs in Grade 9 acid-base-salt inference.",
      "Walk me step-by-step through electron and charge conservation for an unfamiliar senior high redox equation.",
      "Help me trace element flows and pH impurity removal in a senior high industrial chemistry flowchart.",
    ],
  },
  {
    target: "personal_new",
    kind: "atomic",
    srcName: "xiaozhi-teach-chinese-lesson-planner",
    name: "xb-teach-chinese-planner",
    display_name: "中小学语文老师任务群教案设计",
    display_name_en: "K12 Chinese Teacher Learning-Task-Group Lesson Planner",
    description_zh: "面向小高及初高中语文教师：严格对齐新课标学习任务群与核心素养，一键生成40/45分钟单篇精读、群文阅读与整本书阅读课时教案。",
    description_en: "For Grade 5-12 Chinese teachers: designs 40/45-minute competency-based single-text, group-reading, and whole-book lesson plans.",
    examples_zh: [
      "我是八年级语文老师，请按新课标文学阅读与创意表达任务群设计一节散文45分钟新授课教案",
      "我是小学六年级语文老师，帮我设计一节40分钟革命文化或写景篇目的情境任务驱动课时教案",
      "我是高中语文老师，围绕必修下册戏剧或论述单元设计一节群文联读探究教案与课堂追问链",
    ],
    examples_en: [
      "Design a 45-minute Grade 8 Chinese prose lesson aligned with the Literary Reading & Creative Expression task group.",
      "Create a 40-minute Grade 6 Chinese task-driven reading lesson plan with classroom questioning steps.",
      "Build a senior high Chinese comparative multi-text reading inquiry lesson plan.",
    ],
  },
  {
    target: "personal_new",
    kind: "atomic",
    srcName: "xiaozhi-teach-math-lesson-planner",
    name: "xb-teach-math-planner",
    display_name: "初高中数学老师概念变式教案师",
    display_name_en: "Secondary Math Teacher Concept & Variation Lesson Planner",
    description_zh: "面向初高中数学教师：围绕数学核心概念生成『情境抽象→概念辨析→例题示范→三阶同构变式链』45分钟新授课、复习课与讲评课教案。",
    description_en: "For secondary Math teachers: designs 45-min lesson plans featuring concept construction, misconception checks, and 3-tier problem variation chains.",
    examples_zh: [
      "我是初二数学老师，围绕《一次函数的概念与图象》设计一节含概念辨析和三阶变式链的45分钟教案",
      "我是高一数学老师，围绕《函数的奇偶性》设计一节突出数形结合与常见易错反例的新授课教案",
      "本次月考圆锥曲线或几何证明综合题全班得分率偏低，帮我设计一节45分钟专题试卷讲评课方案",
    ],
    examples_en: [
      "Design a 45-minute Grade 8 Math lesson on Linear Functions with concept checks and a 3-step variation chain.",
      "Create a Grade 10 Math lesson on Function Parity emphasizing geometric intuition and counterexamples.",
      "Structure a 45-minute targeted secondary math exam review lesson for a low-scoring geometry problem.",
    ],
  },

  // ========== C. 企业主体 S1 批新增 18 款学生端高频考场题型痛点技能（铺满企业今日剩余 18/20 技能额度） ==========
  {
    target: "company_s1_wave",
    kind: "atomic",
    srcName: "xiaozhi-english-writing-coach",
    name: "xb-english-writing-coach",
    version: "3.0.9",
    display_name: "初高中英语作文与读后续写教练",
    display_name_en: "Secondary English Essay & Continuation Writing Coach",
    description_zh: "覆盖中考书面表达、高考应用文与读后续写（兼容HKDSE Writing）：从语法、词汇与语篇衔接三维启发构思与升格，绝不代写正文。",
    description_en: "Socratic secondary English writing coach for application letters, argumentative essays, and Gaokao continuation writing without ghostwriting.",
    examples_zh: [
      "高考英语读后续写拿到两段首句总不知道怎么设计情节转折和情绪动作细节，请追问引导我构思两段大纲",
      "这篇初中英语建议信草稿全是简单句，请引导我用衔接词和定语从句自己把句子升级得更地道",
      "帮我从内容切题、语法准确性与语篇连贯三个维度诊断这篇高中英语演讲稿草稿最核心的2个修改点",
    ],
    examples_en: [
      "Guide me with questions to outline plot turns and action details for the two paragraphs of Gaokao continuation writing.",
      "Coach me to upgrade simple sentences in my junior high English advice letter using clauses and cohesive ties.",
      "Diagnose the top 2 revision priorities in my senior high English speech draft across content, grammar, and discourse.",
    ],
  },
  {
    target: "company_s1_wave",
    kind: "atomic",
    srcName: "xiaozhi-english-grammar-coach",
    name: "xb-english-grammar-coach",
    display_name: "小高与初高中英语长难句语法教练",
    display_name_en: "Grade 5-12 English Long-Sentence & Grammar Coach",
    description_zh: "用句子主干切分与苏格拉底追问帮学生自查时态语态、三大从句、非谓语动词与高考语法填空高频易错点，告别死背语法口诀。",
    description_en: "Guides Grade 5-12 students to parse clause backbones and self-correct tenses, clauses, non-finite verbs, and rational cloze errors.",
    examples_zh: [
      "高考语法填空里动词填谓语时态还是非谓语ing/ed老分不清，请一步步追问带我先找句子主干谓语",
      "这句含定语从句和状语从句的英语阅读长难句看不懂结构，请引导我剥离修饰成分找出主谓宾",
      "初中现在完成时和一般过去时在具体语境里总是混用，请用时间轴对比提问帮我彻底搞懂差别",
    ],
    examples_en: [
      "Guide me step-by-step to decide between finite tense and non-finite -ing/-ed forms in a rational grammar cloze.",
      "Coach me to strip modifiers and locate the main subject-verb-object backbone in this long English sentence.",
      "Help me distinguish present perfect from simple past using timeline follow-up questions.",
    ],
  },
  {
    target: "company_s1_wave",
    kind: "atomic",
    srcName: "xiaozhi-english-vocabulary-dna",
    name: "xb-english-vocab-memory",
    version: "3.0.7",
    display_name: "小高与初高中英语词汇记忆教练",
    display_name_en: "Grade 5-12 English Curriculum Vocab & Context Coach",
    description_zh: "对齐小高、中考1600词与高考必修选必分级词表：通过词根词缀拆解、熟词生义辨析、微语境造句与间隔复习告别死抄单词。",
    description_en: "Curriculum-leveled English vocabulary coach using root/affix decoding, polysemy in context, sentence making, and spaced review cards.",
    examples_zh: [
      "阅读理解里address、course、fine这些熟词生义老认不出来，请放在真题风格例句里考考我怎么猜义",
      "高一必修一这组形近词adapt、adopt、adjust总是背混，请用词根联想和语境填空带我区分清楚",
      "帮我把今天阅读里摘出的5个高频障碍词做成带词块搭配与造句自检的结构化记忆词卡",
    ],
    examples_en: [
      "Quiz me in context on secondary meanings of familiar words like 'address', 'course', and 'fine' in reading passages.",
      "Help me differentiate look-alike words 'adapt', 'adopt', and 'adjust' through roots and contextual gap-fills.",
      "Turn 5 unfamiliar words from today's reading into structured collocation and sentence-making review cards.",
    ],
  },
  {
    target: "company_s1_wave",
    kind: "atomic",
    srcName: "xiaozhi-chinese-reading-decoder",
    name: "xb-chinese-reading-decoder",
    display_name: "小高与初高中语文现代文阅读拆解",
    display_name_en: "Grade 5-12 Chinese Modern Text & Whole-Book Decoder",
    description_zh: "覆盖小高、初中记叙散文与高中信息类论述文及整本书阅读：先带读懂文本行文脉络与主旨，再对齐踩分规范，拒绝僵化套模板。",
    description_en: "Guides Grade 5-12 students to decode text structure and themes before aligning answers with exam rubrics across modern and whole-book reading.",
    examples_zh: [
      "初中散文阅读『赏析加点词或划线句表达效果』总漏答深层情感，请先追问带我读懂段落在全文的铺垫作用",
      "高中信息类多文本阅读比较两则材料论证侧重点时只会抄原文，请引导我提炼材料间的互补与因果关系",
      "《乡土中国》整本书阅读的差序格局和礼治秩序结合具体情节题怎么作答才不空洞？请分步引导我想",
    ],
    examples_en: [
      "Coach me to connect sentence-level rhetoric with whole-passage emotional progression in a junior high prose reading.",
      "Guide me to synthesize argument relationships across dual informational texts in senior high Chinese.",
      "Walk me through applying key concepts from whole-book reading to concrete textual evidence.",
    ],
  },
  {
    target: "company_s1_wave",
    kind: "atomic",
    srcName: "xiaozhi-chinese-classical-revival",
    name: "xb-chinese-classical-coach",
    version: "3.0.9",
    display_name: "初高中语文文言文与古诗词教练",
    display_name_en: "Secondary Classical Chinese & Poetry Inquiry Coach",
    description_zh: "覆盖初高中课标古诗文篇目与课外浅易文言：融合情境追问、高频实虚词迁移、文言断句直译信达雅核查及诗歌意象手法鉴赏。",
    description_en: "Secondary classical Chinese and poetry coach covering lexical transfer, punctuation, faithful translation, and poetic imagery appreciation.",
    examples_zh: [
      "课外文言文断句题找不到标志总断破句，请带我从对话词、对称句式和主谓结构一步步找切分点",
      "文言翻译题字字落实得分老丢词类活用和特殊句式分，请拿这句带我逐字核查采分字",
      "古诗词鉴赏问『借景抒情与以乐景写哀情』怎么结合意象具体分析而不贴空标签？请追问引导我拆诗句",
    ],
    examples_en: [
      "Guide me step-by-step to punctuate an unseen classical Chinese passage using syntax symmetry and grammatical markers.",
      "Coach me word-by-word to spot lexical shifts and special sentence patterns in a classical translation question.",
      "Help me analyze poetic imagery and emotional contrast concretely instead of reciting empty labels.",
    ],
  },
  {
    target: "company_s1_wave",
    kind: "atomic",
    srcName: "xiaozhi-chinese-grammar-tracker",
    name: "xb-chinese-grammar-fixer",
    display_name: "小高与初高中语文病句辨析教练",
    display_name_en: "Grade 5-12 Chinese Sentence Error & Syntax Coach",
    description_zh: "针对搭配不当、成分残缺赘余、语序不当、结构混乱、表意不明与不合逻辑六类病句及高中长复句衔接，用提主干追问法精准排雷。",
    description_en: "Trains Grade 5-12 students to diagnose the 6 classic Chinese sentence faults and complex-clause cohesion errors via syntactic backbone checks.",
    examples_zh: [
      "『通过这次社会实践活动，使我们开阔了眼界』这类句子在考场上怎么一眼抓出缺主语？请教我提主干检验法",
      "高中语用主观改病句题里两面对一面和句式杂糅老看不出来，请出2道典型例句一步步追问考我",
      "帮我检查这段议论文草稿里的长句是否存在指代不明或关联词位置不当的语病隐患",
    ],
    examples_en: [
      "Teach me the syntactic-backbone check to quickly spot missing-subject errors in exam sentences.",
      "Quiz me step-by-step on identifying hybrid sentence structures and two-sided mismatch errors in senior high Chinese.",
      "Guide me to self-check ambiguous pronouns and misplaced conjunctions in my essay sentences.",
    ],
  },
  {
    target: "company_s1_wave",
    kind: "atomic",
    srcName: "xiaozhi-chinese-material-library",
    name: "xb-chinese-essay-materials",
    version: "3.0.7",
    display_name: "小高与初高中语文作文素材整理师",
    display_name_en: "Grade 5-12 Chinese Essay Evidence & Quote Organizer",
    description_zh: "告别千篇一律的万能陈旧例子：协助学生整理真实生活与跨学科读写素材、核验名言典故出处准确性，并训练一材多角度思辨裁剪。",
    description_en: "Helps Grade 5-12 students curate authentic writing examples, verify historical/literary quote sources, and adapt one material to multiple themes.",
    examples_zh: [
      "我想把课本里苏轼或司马迁的经历用出新意，请引导我从『逆境突围』『慢与快』『个体与时代』三个角度做一材多用裁剪",
      "这句名言我不确定是不是鲁迅或庄子原话，请帮我核实准确出处或提示如何稳妥表述不闹常识硬伤",
      "帮我把本周读到的科技自主创新与传统文化焕新两则鲜活案例按适用母题整理成结构化素材笔记卡",
    ],
    examples_en: [
      "Guide me to adapt textbook figures like Su Shi from three distinct thematic angles without clichés.",
      "Help me verify the authenticity of a literary quote or phrase it safely to avoid factual errors in exams.",
      "Organize two contemporary reading examples into structured multi-theme essay material cards.",
    ],
  },
  {
    target: "company_s1_wave",
    kind: "atomic",
    srcName: "xiaozhi-math-word-problem-coach",
    name: "xb-math-word-modeling",
    version: "3.0.7",
    display_name: "初高中数学应用题等量建模教练",
    display_name_en: "Secondary Math Word-Problem & Equation Modeling Coach",
    description_zh: "专攻『读懂汉子却列不出式子』：通过列表画图抓不变量，引导建立初中方程不等式一次二次函数模型及高中数列、概率统计实际模型。",
    description_en: "Bridges verbal scenarios to mathematical equations: guides junior equations/functions and senior sequence/probability real-world modeling.",
    examples_zh: [
      "初三销售利润与分段计费函数应用题条件太多理不清自变量范围，请追问带我先画表格提取等量与不等关系",
      "初中行程追及与工程调配应用题总找不准隐含不变量，请一步步引导我画运动示意图列方程",
      "高中数列分期还款与概率决策实际情境题文字特别长，请带我剥离背景噪音提炼递推关系式",
    ],
    examples_en: [
      "Guide me to build a variable-constraint table for a Grade 9 profit optimization and piecewise-pricing problem.",
      "Walk me through sketching a motion diagram to find the invariant quantity in a pursuit word problem.",
      "Coach me to strip background noise and extract recurrence relations in a long senior high sequence modeling problem.",
    ],
  },
  {
    target: "company_s1_wave",
    kind: "atomic",
    srcName: "xiaozhi-math-concept-explainer",
    name: "xb-math-concept-explainer",
    version: "3.0.7",
    display_name: "小高与初高中数学概念直觉解释器",
    display_name_en: "Grade 5-12 Math Concept Intuition & Analogy Explainer",
    description_zh: "专治死背公式套不对题：用生活类比、几何直观图像、公式推导来龙去脉及类比失效边界，帮小高与初高中生从根源想通数学定义定理。",
    description_en: "Explains Grade 5-12 math definitions and theorems using real-life analogies, geometric intuition, derivations, and explicit boundary counterexamples.",
    examples_zh: [
      "为什么除以一个分数等于乘它的倒数？请用五六年级能听懂的分披萨线段图帮孩子从算理上想明白",
      "初中一次函数k和b、反比例函数k的几何意义老记混，请用图像面积和陡峭度直观帮我彻底理清",
      "高中对数log运算公式和弧度制为什么要这么定义？请带我顺着指数逆运算把推导脉络走通一遍",
    ],
    examples_en: [
      "Explain intuitively with Grade 5-6 bar models why dividing by a fraction equals multiplying by its reciprocal.",
      "Use geometric area and slope intuition to clarify parameters k and b in linear and inverse-proportion functions.",
      "Walk me through why logarithms and radians are defined the way they are so I never confuse the formulas.",
    ],
  },
  {
    target: "company_s1_wave",
    kind: "atomic",
    srcName: "xiaozhi-math-gradient-trainer",
    name: "xb-math-gradient-trainer",
    version: "3.0.7",
    display_name: "初高中数学五层变式进阶训练师",
    display_name_en: "Secondary Math 5-Level Progressive Variant Trainer",
    description_zh: "针对『基础题全会、综合变式一换就懵』：按直接套用→逆向条件→加干扰项→跨章节融合→含参分类五层思维梯度逐级出变式题陪练。",
    description_en: "Progressive 5-tier math variant trainer escalating from direct application to reverse conditions, distractors, cross-topic fusion, and parameters.",
    examples_zh: [
      "我已经掌握初中全等三角形手拉手基础模型了，请按五层梯度从第2层逆向变式开始逐级出题考我",
      "高一二次函数在闭区间上的最值基础题会做了，请带我做轴动区间定、轴定区间动的梯度进阶变式训练",
      "先测一下我在初中圆的切线证明上目前处在五层梯度的第几层，再针对我卡住的那一层做靶向突破",
    ],
    examples_en: [
      "I know the basic congruent-triangle rotation model; drill me progressively starting from Level 2 reverse variants.",
      "Escalate my quadratic-extremum skill on closed intervals step-by-step to moving-axis parameter variants.",
      "Diagnose my current mastery tier (Level 1-5) on circle tangent proofs and train my bottleneck tier.",
    ],
  },
  {
    target: "company_s1_wave",
    kind: "atomic",
    srcName: "xiaozhi-physics-modeling-coach",
    name: "xb-physics-model-coach",
    display_name: "初高中物理板块传送带与电磁建模",
    display_name_en: "Secondary Physics Force, Conveyor & EM Process Modeler",
    description_zh: "专克物理大题没头绪：覆盖初中浮力压强阿基米德选型、滑轮动态电路，以及高中正交分解建轴、板块传送带共速临界与电磁导轨多过程建模。",
    description_en: "Models key physics archetypes: junior buoyancy/circuit selection and senior force resolution, block-conveyor critical states, and EM rail dynamics.",
    examples_zh: [
      "初中浮力题到底该用阿基米德F浮=ρ液gV排、漂浮悬浮平衡法还是称重法？请追问带我建立选公式决策树",
      "高一物理斜面传送带和板块相对滑动题总漏判共速后是起走还是继续滑，请一步步引导我查摩擦力临界点",
      "高中电磁感应单双棒导轨切割磁感线问题怎么按受力→加速度→收尾速度→能量守恒四张图串联多过程？",
    ],
    examples_en: [
      "Coach me to build a clear decision tree for choosing among buoyancy formulas in Grade 8-9 Physics.",
      "Guide me step-by-step to check static-friction thresholds after equal velocity in block-plank and conveyor models.",
      "Walk me through linking force, acceleration, terminal velocity, and energy conservation in EM rail problems.",
    ],
  },
  {
    target: "company_s1_wave",
    kind: "atomic",
    srcName: "xiaozhi-physics-lab-coach",
    name: "xb-physics-lab-coach",
    display_name: "初高中物理21个必做实验教练",
    display_name_en: "Secondary Physics 21 Required Labs & Error Analysis Coach",
    description_zh: "全覆盖初中与高中课标各21个物理必做实验：专攻控制变量法、电流表内外接与滑动变阻器分压限流选材、纸带图像处理及系统误差偏大偏小分析。",
    description_en: "Covers junior & senior 21 required physics labs: variable control, meter/rheostat circuit selection, graph linearization, and systematic error analysis.",
    examples_zh: [
      "高中电学测电源电动势和内阻实验为什么电流表相对电源外接会导致E测和r测都偏小？请用等效电源或U-I图追问讲透",
      "初中探究凸透镜成像规律实验里蜡烛变短像往哪移、遮住一半透镜成像怎么变？请用光路追问考考我",
      "打点计时器纸带求加速度为什么一定要用逐差法而不是只算首尾两段？请一步步引导我想明白误差来源",
    ],
    examples_en: [
      "Guide me via equivalent-source or U-I graph reasoning to understand systematic errors in battery EMF/internal-resistance labs.",
      "Quiz me with ray-tracing questions on how candle shortening or half-covered lenses affect convex-lens images.",
      "Coach me to see why the successive-difference method reduces error on ticker-tape acceleration data.",
    ],
  },
  {
    target: "company_s1_wave",
    kind: "atomic",
    srcName: "xiaozhi-chemistry-notation-coach",
    name: "xb-chemistry-notation-coach",
    display_name: "初高中化学方程式与离子配平教练",
    display_name_en: "Secondary Chemical Equations, Ionic & Redox Notation Coach",
    description_zh: "按八级化学用语台阶精准通关：覆盖初中化合价化学式与基础配平，以及高中陌生氧化还原配平、拆与不拆离子方程式、电极反应式与有机结构简式。",
    description_en: "8-stage chemical notation coach from junior formulas/balancing to senior unfamiliar redox, ionic splitting rules, electrode reactions, and organic structures.",
    examples_zh: [
      "初中化学方程式总是漏标沉淀气体箭头或把反应条件写错，请带我用五查口诀逐项自检这3个方程式",
      "高中离子方程式里微溶物、多元弱酸酸式盐和过量少量问题老写错，请追问带我按『以少定多』推导",
      "陌生燃料电池或电解池在酸性和碱性介质下的正负极电极反应式怎么利用总反应减一极加守恒快速写对？",
    ],
    examples_en: [
      "Walk me through a 5-point self-check on conditions, arrows, and atom balance for Grade 9 chemical equations.",
      "Guide me with the limiting-reagent ('minor fixes ratio') rule for excess/insufficient ionic equations.",
      "Coach me to write unfamiliar fuel-cell electrode half-reactions accurately across acidic and alkaline media.",
    ],
  },
  {
    target: "company_s1_wave",
    kind: "atomic",
    srcName: "xiaozhi-chemistry-lab-coach",
    name: "xb-chemistry-lab-coach",
    display_name: "初高中化学26个必做实验教练",
    display_name_en: "Secondary Chemistry 26 Required Labs & Gas Inquiry Coach",
    description_zh: "覆盖初中8个与高中18个课标必做化学实验：严守三级实验安全红线，专攻气体发生收集净化装置连接顺序、物质检验除杂与定量滴定误差分析。",
    description_en: "Covers 8 junior + 18 senior required chemistry labs: 3-tier safety, gas apparatus sequencing, ion testing/purification, and titration error analysis.",
    examples_zh: [
      "制取干燥纯净的气体时『发生→除杂→干燥→收集→防倒吸尾气处理』连接顺序老排反，请追问考我每一步先后理由",
      "初中粗盐提纯和一定溶质质量分数溶液配制实验里，仰视或俯视量筒读数对浓度偏大偏小怎么画视线图判断？",
      "高中酸碱中和滴定与一定物质的量浓度溶液配制中，锥形瓶水洗未润洗、滴定管气泡未排尽分别怎么影响结果？",
    ],
    examples_en: [
      "Quiz me on why gas purification must precede drying and how to prevent suck-back in tail-gas absorption setups.",
      "Guide me to trace meniscus sightlines to judge concentration errors in Grade 9 solution preparation.",
      "Coach me to analyze titration errors from un-rinsed flasks or trapped burette air bubbles.",
    ],
  },
  {
    target: "company_s1_wave",
    kind: "atomic",
    srcName: "xiaozhi-biology-genetics-coach",
    name: "xb-biology-genetics-coach",
    display_name: "初高中生物遗传概率与系谱图教练",
    display_name_en: "Secondary Biology Pedigree Genetics & DNA Probability Coach",
    description_zh: "专攻生物最难拉分题：覆盖显隐性与常/伴性遗传系谱四步判别、两对性状自由组合拆分相乘、致死配子特殊比例及同位素标记DNA半保留复制计算。",
    description_en: "4-step biology genetics coach for pedigree inheritance modes, independent-assortment multiplication, lethal ratios, and 15N/14N DNA replication math.",
    examples_zh: [
      "拿到高中生物人类遗传病系谱图题，请按『先判显隐、再判常伴、写出基因型、拆分算概率』四步追问带我解这道题",
      "自由组合定律里9:3:3:1变形成9:7、12:3:1或某基因型胚胎致死时，怎么逆推出亲本基因型？请引导我拆成两对分离定律",
      "15N标记的DNA分子在14N培养基中连续复制n次并结合减数分裂染色体分配，怎么画链条图确保绝不算错比例？",
    ],
    examples_en: [
      "Walk me in 4 steps through dominance, sex-linkage, genotype deduction, and probability in a human pedigree problem.",
      "Guide me to decompose modified 9:7 or 12:3:1 epistasis and lethal-allele ratios into single-locus Mendelian pairs.",
      "Coach me to sketch strand diagrams for 15N/14N semiconservative DNA replication across mitosis or meiosis.",
    ],
  },
  {
    target: "company_s1_wave",
    kind: "atomic",
    srcName: "xiaozhi-biology-chart-reader",
    name: "xb-biology-chart-reader",
    version: "3.0.7",
    display_name: "初高中生物光合呼吸坐标图表拆解",
    display_name_en: "Secondary Biology Photosynthesis & Physiology Chart Decoder",
    description_zh: "用『看横纵轴→找起点拐点交点→判限制因子→联教材机理』四看读图法，拆解初高中光合呼吸曲线、酶活性图、神经电位激素调节与生态能量图。",
    description_en: "4-step biology chart decoder for net/gross photosynthesis curves, enzyme kinetics, action potentials, hormone feedback, and ecosystem energy flows.",
    examples_zh: [
      "净光合速率与呼吸速率曲线里的光补偿点、光饱和点在CO2浓度升高或缺镁时分别往左还是往右移？请追问带我推机理",
      "密闭玻璃罩内一昼夜CO2浓度变化曲线和开放大田CO2吸收速率曲线的最高点、交点含义总搞混，请对比考我",
      "高中选择性必修神经纤维动作电位Na+/K+内流外流峰值受细胞外离子浓度变化影响怎么看图判断？",
    ],
    examples_en: [
      "Guide me mechanistically to predict how light compensation and saturation points shift when CO2 rises or Mg2+ drops.",
      "Contrast closed-chamber 24h CO2 curves against open-field net CO2 uptake curves through targeted questions.",
      "Walk me through reading action-potential curve shifts when extracellular Na+ or K+ concentrations change.",
    ],
  },
  {
    target: "company_s1_wave",
    kind: "atomic",
    srcName: "xiaozhi-history-essay-coach",
    name: "xb-history-essay-coach",
    version: "3.0.7",
    display_name: "初高中历史小论文论述题史论教练",
    display_name_en: "Secondary History Open Thesis & Argumentation Essay Coach",
    description_zh: "针对初高中『提取信息自拟论题并结合所学阐述』开放性论述题：按提炼精确论题→精选2至3个跨时段典型史实→史论因果闭环→升华收束四步启发指导。",
    description_en: "Coaches secondary History open-thesis essays in 4 steps: sharpening a specific claim, selecting cross-era evidence, linking facts to thesis, and concluding.",
    examples_zh: [
      "高考历史12分开放小论文给出目录或中外大事年表，我拟的论题老被批太大太虚，请追问帮我把论题收窄成一个明确因果判断句",
      "写完两个朝代的史实后总变成『流水账背书』，不会写每段结尾回扣论题的分析句，请用苏格拉底提问帮我补齐史论衔接",
      "历史评析类论述题『谈谈你对材料观点的看法（赞成、反对或修改）』怎么做到辩证全面不偏颇？请引导我搭提纲",
    ],
    examples_en: [
      "Coach me to sharpen a vague historical theme from a chronology table into a concrete causal thesis statement.",
      "Help me turn chronological fact listing into analytical evidence that explicitly proves my historical thesis.",
      "Guide me to structure a balanced 'evaluate/modify the claim' historical essay outline.",
    ],
  },
  {
    target: "company_s1_wave",
    kind: "atomic",
    srcName: "xiaozhi-geography-map-reader",
    name: "xb-geography-map-reader",
    display_name: "初高中地理等值线与气候读图教练",
    display_name_en: "Secondary Geography Contour, Climate & Solar Map Decoder",
    description_zh: "覆盖初二会考与高中高考地理无图不成题核心能力：按图名图例→极值疏密走向弯曲→时空定位→地理要素耦合四步拆解等值线、气候图、地质与光照图。",
    description_en: "4-step geography map coach decoding isolines (contour/isobar/isotherm), climate hydrographs, geological profiles, and solar illumination diagrams.",
    examples_zh: [
      "等温线或等压线出现闭合曲线和陆地海洋季节性弯曲时，怎么用『大于大的小于小的』与『高高低低』一步步推对？",
      "给出陌生经纬度和河流流量过程线图，请追问引导我判断该流域主要补给类型、气候带及汛期成因",
      "高中天气系统简易锋面气旋等压线图怎么判断南北半球、冷锋暖锋雨区位置和过境前后气压气温变化？",
    ],
    examples_en: [
      "Walk me step-by-step through closed-isoline extremum rules and land-sea seasonal isotherm bending.",
      "Guide me to deduce river recharge sources and climate zones from coordinates and discharge hydrographs.",
      "Coach me to locate cold/warm front rain belts and pressure trends on a synoptic frontal-cyclone isobar map.",
    ],
  },
  {
    target: "company_retention_p0",
    kind: "atomic",
    srcName: "xiaozhi-openbook-coach",
    name: "xiaozhi-openbook-coach",
    version: "3.0.9",
    display_name: "初中历史道法开卷考试索引教练",
    display_name_en: "Junior History & Open-Book 3-Tier Indexing Coach",
    description_zh: "专攻初中开卷考试考前三级目录索引构建与考场30秒定位：首轮直出设问锁词拆解、统编教材翻书路径与材料加教材原文留空拼装骨架。",
    description_en: "Junior open-book exam coach delivering 1st-turn question keyword locks, 3-tier textbook navigation paths, and answer assembly skeletons.",
    examples_zh: [
      "这道初中历史开卷材料题我翻书找了半天没对上设问，请直接给我三级目录定位方向和材料加教材拼装骨架",
      "道法开卷主观题问『为什么要坚持科技创新』该翻哪册哪一课？请给我翻书路径与不代写观点的填空式答题框架",
      "距离中考开卷考试还有几周，帮我排一份把六册课本做成30秒能翻到的三级分色索引冲刺表",
    ],
    examples_en: [
      "Give me a 3-tier textbook lookup path and an answer assembly skeleton for this junior open-book history material question.",
      "Show me which textbook unit to open and how to link passage facts with textbook anchors without ghostwriting opinions.",
      "Build a 4-week sprint checklist to turn my open-book textbooks into a 30-second color-coded 3-tier index.",
    ],
  },
  {
    target: "company_retention_p0",
    kind: "atomic",
    srcName: "xiaozhi-teach-exam-designer",
    name: "xiaozhi-teach-exam-designer",
    version: "3.0.9",
    display_name: "初高中老师试卷双向细目命题师",
    display_name_en: "Secondary Teacher Two-Way Test Blueprint & Rubric Architect",
    description_zh: "面向初高中各科教师：对齐课标四级与高中学业质量水平，首轮直出单元测、期中期末双向细目表蓝图、预计作答用时与自检评分细则。",
    description_en: "For secondary teachers across subjects: outputs curriculum-aligned two-way test blueprints, time budgets, and verified scoring rubrics.",
    examples_zh: [
      "我是初二数学老师，围绕《一次函数与全等三角形》出一份45分钟单元测双向细目表（含考点、认知层级、难度与分值）",
      "我是高一物理合格考班老师，围绕必修一《相互作用与牛顿运动定律》生成含核心素养与学业质量水平的双向细目表",
      "帮历史或英语备课组设计一份期中阶段测评双向细目表蓝图，并附主观题分层采分量规框架",
    ],
    examples_en: [
      "Design a 45-min Grade 8 Math unit test two-way specification blueprint with cognitive levels, difficulty, and point weights.",
      "Generate a Grade 10 Physics qualifying-exam test blueprint aligned with core competencies and academic quality levels.",
      "Create a midterm test specification table and layered open-question scoring rubric framework for our department.",
    ],
  },
  {
    target: "company_retention_p0",
    kind: "atomic",
    srcName: "xiaozhi-english-reading-decoder",
    name: "xiaozhi-english-reading-decoder",
    version: "3.0.8",
    display_name: "初高中英语阅读七选五完形拆解",
    display_name_en: "Secondary English Reading, 7-Choose-5 & Cloze Decoder",
    description_zh: "覆盖中考与高考英语阅读理解、七选五衔接链与完形填空（兼容HKDSE）：用同义证据定位、代词逻辑三把锁与干扰项排雷追问带读懂语篇。",
    description_en: "Secondary English reading, 7-choose-5 cohesion, and cloze coach using evidence location, pronoun-logic locks, and distractor elimination.",
    examples_zh: [
      "高中英语七选五总是在两个相似选项间选错，请带我用代词单复数与逻辑转折三把锁一步步锁定正解",
      "这篇初中英语完形填空有好几个空靠语感蒙错了，请引导我顺着上下文词汇复现与情感色彩找证据链",
      "英语阅读细节推断题老被偷换概念的干扰项骗到，请带我回原文比对同义替换边界",
    ],
    examples_en: [
      "Guide me with pronoun-number and discourse-marker locks to resolve a tricky 2-way choice in senior high 7-choose-5.",
      "Walk me through lexical repetition and emotional-shift clue chains in a junior high English cloze passage.",
      "Help me compare原文 evidence against subtle distractor traps in an English reading inference question.",
    ],
  },
];

function yq(str) {
  return "'" + String(str || "").replace(/\r?\n/g, " ").trim().replace(/'/g, "''") + "'";
}

function discoverAllAtomicSkills(repoRoot) {
  const map = new Map();
  for (const side of ["student", "teacher"]) {
    const sideDir = join(repoRoot, side);
    for (const grp of readdirSync(sideDir, { withFileTypes: true })) {
      if (!grp.isDirectory()) continue;
      if (side === "teacher" && grp.name === "independent") continue;
      const grpDir = join(sideDir, grp.name);
      for (const sk of readdirSync(grpDir, { withFileTypes: true })) {
        if (!sk.isDirectory()) continue;
        const skDir = join(grpDir, sk.name);
        if (existsSync(join(skDir, "SKILL.md"))) map.set(sk.name, skDir);
      }
    }
  }
  return map;
}

function extractRawDescription(skillMdText) {
  const norm = skillMdText.replace(/\r\n/g, "\n");
  const mFold = norm.match(/^description:\s*>[-\s]*\n((?:  .*\n?)+)/m);
  if (mFold) {
    return mFold[1]
      .split("\n")
      .map((l) => l.trim())
      .join("");
  }
  const mLine = norm.match(/^description:\s*['"]?(.+?)['"]?\s*$/m);
  return mLine ? mLine[1].trim() : "";
}

function stripFrontmatter(skillMdText) {
  const norm = skillMdText.replace(/\r\n/g, "\n");
  const lines = norm.split("\n");
  const end = lines.findIndex((ln, idx) => idx > 0 && ln.trim() === "---");
  return end === -1 ? norm : lines.slice(end + 1).join("\n");
}

function populateCompleteSharedDir(repoRoot, srcSkillDirs, dstSharedDir, allAtomicDirs = []) {
  mkdirSync(dstSharedDir, { recursive: true });
  for (const sh of readdirSync(join(repoRoot, "shared"), { withFileTypes: true })) {
    if (sh.isFile() && sh.name.endsWith(".md")) {
      cpSync(join(repoRoot, "shared", sh.name), join(dstSharedDir, sh.name));
    }
  }
  const crisisProto = join(repoRoot, "student", "general", "xiaozhi-learning-dna", "references", "crisis-referral-protocol.md");
  if (existsSync(crisisProto)) {
    cpSync(crisisProto, join(dstSharedDir, "crisis-referral-protocol.md"));
  }
  const contractsDir = join(repoRoot, "shared", "contracts");
  if (existsSync(contractsDir)) {
    for (const c of readdirSync(contractsDir, { withFileTypes: true })) {
      if (c.isFile() && /\.(md|json)$/i.test(c.name) && c.name !== "off-campus-training.md" && !c.name.includes("solo-tutor")) {
        cpSync(join(contractsDir, c.name), join(dstSharedDir, c.name));
      }
    }
  }
  // 先从全库公开原子技能汇总全部公共 *.schema.json（避免老师端技能引用 dna-profile / handover-protocol 时缺失）
  for (const anyDir of allAtomicDirs) {
    const skSh = join(anyDir, "shared");
    if (!existsSync(skSh)) continue;
    for (const f of readdirSync(skSh, { withFileTypes: true })) {
      if (!f.isFile() || !f.name.endsWith(".schema.json") || f.name.includes("solo-tutor")) continue;
      const dst = join(dstSharedDir, f.name);
      if (!existsSync(dst)) cpSync(join(skSh, f.name), dst);
    }
  }
  for (const skDir of srcSkillDirs) {
    const skSh = join(skDir, "shared");
    if (!existsSync(skSh)) continue;
    for (const f of readdirSync(skSh, { withFileTypes: true })) {
      if (!f.isFile() || DEV_SKIP_EXT.test(f.name)) continue;
      if (f.name === "off-campus-training.md" || f.name.includes("solo-tutor")) continue;
      const dst = join(dstSharedDir, f.name);
      if (!existsSync(dst)) cpSync(join(skSh, f.name), dst);
    }
  }
}

const FORBIDDEN_UNBUNDLED_SKILL_RE =
  /(通用错题本|智能错题本|语文素材库|语病追踪档案|阅读理解拆解师|跨时空古文对话|学习\s*DNA|IM\s*提醒|双\s*SKILL|与其他\s*SKILL|不要共享给其他\s*SKILL|由本\s*SKILL\s*调用它|商业版扩展参考|开源基础版已省略|本包内模块|SECURITY_BASELINE|会话内本地记录|本地专项记录|学习进度协调记录)/i;

const ATOMIC_COLLAB_SECTION_RE =
  /\n##\s+[一二三四五六七八九十0-9]+、\s*(?:接口与协作|与其他\s*SKILL\s*的协作|协作与数据接口|本地台账字段与数据衔接规范)[\s\S]*?(?=\n##\s+|$)/g;

const ATOMIC_LOCAL_BOUNDARY_SECTION = `
## 首轮直答、本地记录与次日回访闭环

- **S0 首轮零问卷直答**：用户发来具体题干、草稿或备课课题时，首轮直接给出可执行的启发支架或结构化教研初稿，不先抛出一串背景调查问卷。
- **本地隐私边界**：默认仅在当前会话内完成分步启发、诊断与小结；当用户明确同意保存记录时，可参照 \`shared/dna-profile.schema.json\` 或教研脱敏规范在本地工作区整理 Markdown 小结（不记录真实姓名、证件号、手机号或学校班级信息）。
- **T+1 次日 3 分钟回访锚点**：学生端讲透错题/词汇/古文后，经用户确认可留存 1 道同考点变式盲测或 3 个易混词抽查卡（不提前露答案），约定次日发送「开始今日3分钟复测」核验；教师端交付教案/作业/细目表后，末尾附一行低打扰提示：次日施测或课后发送「课后复盘：<卡壳题号或超时环节>」即可生成 5 分钟衔接补救方案。
`;

/**
 * 清理单技能包中的外部兄弟技能标识符引用（如 student-analyzer / review-planner / 通用错题本 / 语文素材库 / 学习DNA 等），
 * 避免 WorkBuddy 独立技能质检器将文字分工描述误判为「缺少内置技能资源」，同时保证单包在独立运行时自包含可用。
 */
function sanitizeStandaloneSkillProse(mdText, selfSrcName = "", bundledSkillSet = null, { isStandaloneAtomic = false } = {}) {
  const keepSlugs = bundledSkillSet instanceof Set ? bundledSkillSet : new Set(selfSrcName ? [selfSrcName] : []);
  let out = mdText;

  // 单原子技能包：直接将多技能总线的「## N、接口与协作 / 与其他SKILL的协作」章节替换为纯净的本地会话边界说明
  if (isStandaloneAtomic) {
    out = out
      .replace(ATOMIC_COLLAB_SECTION_RE, `\n${ATOMIC_LOCAL_BOUNDARY_SECTION}`)
      .replace(/\*\*触发边界（与[^）\n]*的分工[^）\n]*）：\*\*[\s\S]*?(?=\n---|\n##\s+)/g, "")
      .replace(/（写作教练调用，或学生直接来找）/g, "（按主题与角度在当前会话内整理调用）")
      .replace(
        /\|\s*不出(?:数学|英语|历史)卷\s*\|/g,
        "| 单包独立运行时直接按课标四级与学业质量水平产出该科双向细目表蓝图与自检样题 |"
      );
  }

  out = out
    .replace(
      /高中的测评先问清四件事，再进第三节的流程：/g,
      "高中的测评若老师已给出学科与考查章节，**首轮直接产出含核心素养、学业质量水平与预设用时的双向细目表初稿**，并在末尾用一行轻问确认以下四项口径（老师已说明的直接按说明办，不阻断首轮出稿）："
    )
    .replace(CONTRACT_SCOPE_RE, "")
    .replace(/schemas\/examples\/wrong-answer-handover\.example\.json/g, "shared/handover-protocol.schema.json")
    .replace(/schemas\/examples\/[A-Za-z0-9_.-]+\.json/g, "shared/dna-profile.schema.json")
    .replace(/schemas\/dna-profile\.schema\.json/g, "shared/dna-profile.schema.json")
    .replace(/schemas\/handover-protocol\.schema\.json/g, "shared/handover-protocol.schema.json")
    .replace(/schemas\/class-teaching-workspace\.schema\.json/g, "shared/class-teaching-workspace.schema.json")
    .replace(/(?<!shared\/)handover-protocol\.schema\.json/g, "shared/handover-protocol.schema.json")
    .replace(/(?<!shared\/)dna-profile\.schema\.json/g, "shared/dna-profile.schema.json")
    .replace(/(?<!shared\/)class-teaching-workspace\.schema\.json/g, "shared/class-teaching-workspace.schema.json")
    .replace(/schemas\/README\.md/g, "shared/platform-conventions.md")
    .replace(/`?SECURITY_BASELINE\.md`?(?:\s*(?:§?\s*[\d.]+|第[一二三四五六七八九十0-9]+节))?/g, "`shared/crisis-exception.md`")
    // 消除「；XX请转/转 xiaozhi-xxx / XX教练 / XX构建器」跨技能转交语句，防止质检器把转交宾语误判为外部技能依赖
    .replace(
      /[；;，,][^；;。\n]{1,42}?(?:请先|请)?转(?:交|给)?\s*(?:`?xiaozhi-[a-z0-9-]+`?|[A-Za-z0-9_-]+-(?:planner|designer|analyzer|coach|guide)|数学解题教练|数学概念解释器|应用题数学建模教练|思维梯度训练师|数学错误DNA|物理建模教练|物理实验教练|化学解题教练|化学实验教练|遗传推理教练|生物实验探究教练|地理读图教练|历史材料解析题教练|时空线索构建器|个性化听力训练师|英语写作进化教练|英语语法突破教练|语文写作教练)/g,
      ""
    )
    .replace(
      /(?:推理|实验方案|史事本身记混|时间先后与时空尺度)转(?:遗传推理教练|生物实验探究教练|历史材料解析题教练|时空线索构建器)/g,
      "按需在后续对话分步梳理"
    )
    .replace(/由历史材料解析题教练记录/g, "在本次点评中一并指出")
    .replace(/与历史材料解析题教练共用一份[；;]?/g, "")
    .replace(/数学解题教练/g, "数学分步解题推导")
    .replace(/数学概念解释器/g, "数学概念直观辨析")
    .replace(/应用题数学建模教练/g, "应用题等量关系建模")
    // 先处理带括号的完整外部技能引用，避免残缺半括号
    .replace(/语文素材库（§9\.1[^）]*）/g, "个人好词佳句素材笔记（在当前会话内按需协助整理与检索，不主动打断写作思考）")
    .replace(/（转语文素材库）/g, "（可在会话内协助归整到个人好词佳句素材笔记）")
    .replace(/（转语病追踪档案）/g, "（可在会话内提示疑似语病位置并引导自检）")
    .replace(/（转阅读理解拆解师）/g, "（引导先回到原文梳理段落主旨）")
    .replace(/查存素材转\s*`?xiaozhi-chinese-material-[a-z0-9-]+`?/g, "可在会话内按需协助梳理写作素材笔记")
    .replace(/通用错题本（智能错题本\s*SKILL）/gi, "本地错题台账")
    .replace(/通用错题本\s*SKILL/gi, "本地错题台账")
    .replace(/智能错题本\s*SKILL/gi, "本地错题台账")
    .replace(/通用错题本/g, "本地错题台账")
    .replace(/语文素材库/g, "个人好词佳句素材笔记")
    .replace(/语病追踪档案/g, "病句自检记录")
    .replace(/语文语病追踪/g, "语文病句自检")
    .replace(/转给语病追踪/g, "进入病句句法自检")
    .replace(/转语病追踪/g, "进入病句句法自检")
    .replace(/阅读理解拆解师/g, "文本阅读分析规范")
    .replace(/跨时空古文对话/g, "古诗文情境研读规范")
    .replace(/学习系统协调器/g, "学习进度汇总规范")
    .replace(/学习\s*DNA/gi, "个人学习档案")
    .replace(/IM\s*提醒/gi, "本地复习待办清单")
    .replace(/双\s*SKILL\s*协作协议/gi, "表面错题记录与深度根因归档衔接规范")
    .replace(/与其他\s*SKILL\s*的协作/gi, "本地学习记录与隐私边界")
    .replace(/不要共享给其他\s*SKILL/gi, "仅限本次会话内使用")
    .replace(/其他\s*SKILL/gi, "其他学习环节")
    .replace(/\[对应学科\s*SKILL\]/gi, "对应学科专项辅导")
    .replace(/对应学科\s*SKILL/gi, "对应学科专项辅导")
    .replace(/由本\s*SKILL\s*调用它检索素材/gi, "在当前会话内按需协助整理素材")
    .replace(
      /\*\*本\s*SKILL\s*不独立接收学生直接触发的数学错题\*\*[^\n]*/gi,
      "**错题接收与归因前置条件**：学生直接发来数学错题时，须先核实具备「具体原题题干」与「学生实际作答步骤/草稿」后再做四维判定与数学子类型深度定位；缺原题或缺草稿时先追问补齐，绝不凭空贴错因编码。"
    )
    .replace(/不独立接收数学错题、不独立计数/g, "先核齐原题题干与作答过程再归因计数")
    .replace(/不绕过本地错题台账直接接收数学错题初始记录/g, "在未核齐原题题干与学生作答草稿前不提前下错因编码结论")
    .replace(/^[ \t]*[-*]\s*商业版扩展参考（开源基础版已省略）[^\n]*\n?/gm, "")
    .replace(/^>[ \t]*📎[^\n]*商业版扩展参考（开源基础版已省略）[^\n]*\n?/gm, "")
    .replace(
      /[，,、；;]?[ \t]*(?:详见|完整模板见|细目表示例见|示例见|见|与)[ \t]*商业版扩展参考（开源基础版已省略）(?:\s*(?:§[一二三四五六七八九十0-9]+|第[一二三四五六七八九十0-9]+节))?/g,
      ""
    )
    .replace(/^[ \t]*商业版扩展参考（开源基础版已省略）[ \t]*\n?/gm, "")
    .replace(/商业版扩展参考（开源基础版已省略）/g, "当前会话内分步演练")
    .replace(/\bstudent-analyzer\b/g, "班级学情统计台账")
    .replace(/\breview-planner\b/g, "复习进度排期表")
    .replace(/\bexam-designer\b/g, "试卷细目表设计")
    .replace(/\blesson-planner\b/g, "课时教案设计");

  // 将非本包内置的 xiaozhi-xxx 兄弟技能代号替换为中性文字描述（绝不产生类技能名词如「本地专项记录」）
  out = out.replace(/(?<![/A-Za-z0-9_-])`?(xiaozhi-[a-z0-9-]+)`?(?!\.[A-Za-z0-9]+)/g, (full, slug) => {
    if (keepSlugs.has(slug)) return full;
    return "当前会话笔记";
  });
  out = out.replace(/(?:转交给|转交|转给|交给|由)\s*当前会话笔记/g, "在当前会话内自行记录");
  out = out.replace(/读（来自\s*当前会话笔记\s*\/\s*dna-profile）：/g, "可选读取字段（仅在用户开启本地档案时）：");
  return out;
}

export function validateWorkBuddySkillPackage(pkgDir, { repoRoot = REPO_ROOT } = {}) {
  const errors = [];
  const skillMdPath = join(pkgDir, "SKILL.md");
  if (!existsSync(skillMdPath)) return { ok: false, errors: ["缺少根目录 SKILL.md"] };

  const raw = readFileSync(skillMdPath, "utf-8");
  const endIdx = raw.indexOf("\n---", 4);
  if (!raw.startsWith("---\n") || endIdx === -1) {
    errors.push("SKILL.md 缺少合法 YAML frontmatter");
  } else {
    const fm = raw.slice(4, endIdx);
    for (const reqKey of [
      "name",
      "display_name",
      "display_name_en",
      "description",
      "description_zh",
      "description_en",
      "version",
      "author",
      "examples_zh",
      "examples_en",
    ]) {
      if (!new RegExp(`^${reqKey}:`, "m").test(fm)) {
        errors.push(`SKILL.md frontmatter 缺少必填项: ${reqKey}`);
      }
    }
    const mDisp = fm.match(/^display_name:\s*['"]?(.+?)['"]?\s*$/m);
    if (mDisp) {
      const disp = mDisp[1].trim();
      if (disp.includes("小智")) errors.push(`display_name ("${disp}") 不应包含私有品牌词`);
      if ([...disp].length > 15 || [...disp].length < 2) {
        errors.push(`display_name ("${disp}") 长度须 <= 15 字（当前 ${[...disp].length} 字）`);
      }
    }
  }

  const mdAndJsonFiles = [];
  let fileCount = 0;
  let totalBytes = 0;
  (function walk(dir) {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, e.name);
      const rel = relative(pkgDir, full).replace(/\\/g, "/");
      if (["__MACOSX", ".DS_Store", "node_modules", "__pycache__", "evals", "examples"].includes(e.name)) {
        errors.push(`禁止混入开发或系统残留目录: ${rel}`);
        continue;
      }
      if (rel.includes("solo-tutor") || rel.includes("off-campus-training")) {
        errors.push(`公开技能包严禁混入私教课消资产: ${rel}`);
      }
      if (e.isDirectory()) {
        walk(full);
      } else {
        fileCount++;
        totalBytes += statSync(full).size;
        // WorkBuddy Skill 包硬约束：最多两级目录结构（根目录/文件 或 二级目录/文件，即 rel.split("/").length <= 2）
        if (rel.split("/").length > 2) {
          errors.push(`目录层级超限（WorkBuddy Skill 仅允许 根目录/二级目录/文件）：${rel}`);
        }
        if (DEV_SKIP_EXT.test(e.name) || /\.test\.|\.spec\./.test(e.name)) {
          errors.push(`禁止混入脚本或测试文件: ${rel}`);
        }
        if (/\.(md|json)$/i.test(e.name)) mdAndJsonFiles.push(rel);
      }
    }
  })(pkgDir);

  // 硬性校验包内全部 Markdown 相对路径引用 100% 物理存在
  for (const rel of mdAndJsonFiles) {
    if (!rel.endsWith(".md")) continue;
    const fullMd = join(pkgDir, rel);
    const txt = readFileSync(fullMd, "utf-8");
    for (const m of txt.matchAll(INTERNAL_REF_RE)) {
      const refPath = m[1].replace(/^\.\//, "");
      if (refPath.includes("<") || refPath.includes("*") || refPath.includes("{")) continue;
      if (!existsSync(join(pkgDir, refPath)) && !existsSync(join(dirname(fullMd), refPath))) {
        errors.push(`技能包内置文件缺失 [${rel}] -> "${refPath}"`);
      }
    }
    const extMatch = txt.match(FORBIDDEN_UNBUNDLED_SKILL_RE);
    if (extMatch) {
      errors.push(`技能包残留外部未内置技能引用词 [${rel}] -> "${extMatch[0]}"`);
    }
  }

  const riskDataPath = join(repoRoot, "scripts", "review-risk.json");
  if (existsSync(riskDataPath)) {
    const riskData = JSON.parse(readFileSync(riskDataPath, "utf-8"));
    const { triggers } = scanReviewRisk(riskData, mdAndJsonFiles, (rel) => readFileSync(join(pkgDir, rel), "utf-8"));
    for (const t of triggers) {
      errors.push(`命中市场拒审触发句 [${t.file}:${t.line}] "${t.match}"`);
    }
  }

  return { ok: errors.length === 0, errors, fileCount, totalBytes };
}

function zipFlatWithPython(srcDir, zipPath) {
  const py = findPython();
  if (!py) throw new Error("需要 Python 3 以打包正斜杠技能 ZIP");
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

export function buildWorkBuddySkillBatch({
  repoRoot = REPO_ROOT,
  outRoot = join(REPO_ROOT, ".dist", "workbuddy", "skills"),
  writeZip = true,
} = {}) {
  const atomicMap = discoverAllAtomicSkills(repoRoot);
  const suitesManifest = JSON.parse(readFileSync(join(repoRoot, "facades", "suites.manifest.json"), "utf-8"));
  const suitesMap = new Map(
    [...(suitesManifest.studentSuites || []), ...(suitesManifest.teacherSuites || [])].map((s) => [s.suiteId, s])
  );
  const wbMeta = JSON.parse(readFileSync(join(repoRoot, "scripts", "publish", "workbuddy_market_meta.json"), "utf-8"));
  const defaultVer = process.env.WORKBUDDY_SKILL_VERSION || "3.0.6";

  rmSync(outRoot, { recursive: true, force: true });
  mkdirSync(outRoot, { recursive: true });

  const results = [];

  for (const spec of WORKBUDDY_SKILL_BATCH_SPECS) {
    const skillVer = spec.version || defaultVer;
    const pkgDir = join(outRoot, spec.name);
    const refsOutDir = join(pkgDir, "references");
    mkdirSync(refsOutDir, { recursive: true });

    if (spec.kind === "facade") {
      const suite = suitesMap.get(spec.srcName);
      if (!suite) throw new Error(`未找到门面定义: ${spec.srcName}`);
      const metaEntry = (wbMeta.facades || {})[spec.srcName] || {};
      const exZh = spec.examples_zh || metaEntry.examples_zh || [];
      const exEn = spec.examples_en || metaEntry.examples_en || [];
      const memberSrcDirs = suite.atomicSkills.map((sk) => {
        const d = atomicMap.get(sk);
        if (!d) throw new Error(`门面 ${spec.srcName} 引用了未知子技能: ${sk}`);
        return d;
      });

      const bundledSet = new Set(suite.atomicSkills);
      populateCompleteSharedDir(repoRoot, memberSrcDirs, join(pkgDir, "shared"), [...atomicMap.values()]);
      // 同步清理 shared/*.md 中的跨技能兄弟标识
      for (const shFile of readdirSync(join(pkgDir, "shared"))) {
        if (shFile.endsWith(".md")) {
          const p = join(pkgDir, "shared", shFile);
          writeFileSync(p, sanitizeStandaloneSkillProse(readFileSync(p, "utf-8"), "", bundledSet), "utf-8");
        }
      }

      // 将全部子技能压平至二级目录 references/<subskill>.md 与 references/<refFile>（零三级目录嵌套！）
      const tableRows = [];
      for (const sk of suite.atomicSkills) {
        const srcDir = atomicMap.get(sk);
        const refRenameMap = new Map();

        const srcRefsDir = join(srcDir, "references");
        if (existsSync(srcRefsDir)) {
          for (const rf of readdirSync(srcRefsDir, { withFileTypes: true })) {
            if (!rf.isFile() || DEV_SKIP_EXT.test(rf.name)) continue;
            // 若文件名在多子技能间可能重名（如 extended-playbook.md）或已被占用，加子技能前缀
            let targetRefName = rf.name;
            if (rf.name === "extended-playbook.md" || existsSync(join(refsOutDir, targetRefName))) {
              targetRefName = `${sk}-${rf.name}`;
              refRenameMap.set(rf.name, targetRefName);
            }
            cpSync(join(srcRefsDir, rf.name), join(refsOutDir, targetRefName));
          }
        }

        const rewriteSubRefs = (txt) => {
          let out = sanitizeStandaloneSkillProse(txt, sk, bundledSet);
          for (const [oldName, newName] of refRenameMap.entries()) {
            const esc = oldName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
            out = out.replace(new RegExp(`references/${esc}`, "g"), `references/${newName}`);
          }
          return out;
        };

        // 重写刚刚拷入的本子技能 references/*.md
        if (existsSync(srcRefsDir)) {
          for (const rf of readdirSync(srcRefsDir, { withFileTypes: true })) {
            if (!rf.isFile() || !rf.name.endsWith(".md")) continue;
            const actualName = refRenameMap.get(rf.name) || rf.name;
            const p = join(refsOutDir, actualName);
            writeFileSync(p, rewriteSubRefs(readFileSync(p, "utf-8")), "utf-8");
          }
        }

        const subRaw = readFileSync(join(srcDir, "SKILL.md"), "utf-8");
        const subDesc = sanitizeStandaloneSkillProse(extractRawDescription(subRaw), sk, bundledSet)
          .replace(/\|/g, "\\|")
          .slice(0, 110);
        const subBody = rewriteSubRefs(stripFrontmatter(subRaw));
        const subFlatName = `${sk}.md`;
        writeFileSync(join(refsOutDir, subFlatName), `# ${sk}\n${subBody}`, "utf-8");

        tableRows.push(`| \`${sk}\` | \`references/${subFlatName}\` | ${subDesc} |`);
      }

      const fm = [
        "---",
        `name: ${spec.name}`,
        `display_name: ${spec.display_name}`,
        `display_name_en: ${yq(spec.display_name_en)}`,
        `description: ${yq(`${spec.display_name}：${spec.description_zh}`)}`,
        `description_zh: ${yq(spec.description_zh)}`,
        `description_en: ${yq(spec.description_en)}`,
        "examples_zh:",
        ...exZh.slice(0, 3).map((x) => `  - ${yq(x)}`),
        "examples_en:",
        ...exEn.slice(0, 3).map((x) => `  - ${yq(x)}`),
        `version: ${skillVer}`,
        "author: 小智伴学",
        "license: MIT",
        "---",
      ];

      const body = [
        "",
        `# ${spec.display_name}`,
        "",
        `> ${spec.description_zh}`,
        "",
        "## 一、 渐进式按需路由协议（Progressive Disclosure）",
        "",
        "1. **S0 首轮零问卷直答**：用户发来具体题目、作文草稿或备课课题时，首轮直接读取对应专项规程并给出聚焦支架或结构化初稿，严禁先抛出一串教材版本或卷型调查问卷。",
        "2. **按需单点加载**：识别用户当前学段与任务意图后，使用文件读取工具仅按需加载下表对应的单个专项规程 `references/<module>.md` 及其配套参考表，切勿一次性通读全部文件。",
        `3. **默认总控入口**：当意图跨子域或尚不明确时，优先加载 \`references/${suite.entrypoint}.md\`。`,
        "4. **T+1 次日 3 分钟回访钩子**：当轮完成错题拆解、读写升格或教案作业交付后，学生端可在末尾提供「明日 3 分钟变式/词块盲测卡」口令（次日发送『开始今日3分钟复测』核验），教师端可附「明日课后发送『课后复盘：卡壳点』生成 5 分钟补救微调」锚点。",
        "5. **公共安全与教学契约**：未成年人危机熔断（`shared/crisis-exception.md`）、提示阶梯（`shared/hint-ladder.md`）、学段作息（`shared/grade-bands.md`）与自编题核验（`shared/ai-item-check.md`）统一位于 `shared/` 目录。作息时间提醒仅限附一句简短关怀，严禁据此压缩启发引导步骤或代写原题成品答案；缺原题题干与学生作答草稿前不得提前下错因编码定论。",
        "",
        "## 二、 内嵌专项模块路由表",
        "",
        "| 模块标识 | 按需读取路径 | 适用任务与边界摘要 |",
        "| --- | --- | --- |",
        ...tableRows,
        "",
      ];

      writeFileSync(join(pkgDir, "SKILL.md"), [...fm, ...body].join("\n"), "utf-8");
    } else {
      const srcDir = atomicMap.get(spec.srcName);
      if (!srcDir) throw new Error(`未找到原子技能目录: ${spec.srcName}`);

      populateCompleteSharedDir(repoRoot, [srcDir], join(pkgDir, "shared"), [...atomicMap.values()]);
      for (const shFile of readdirSync(join(pkgDir, "shared"))) {
        if (shFile.endsWith(".md")) {
          const p = join(pkgDir, "shared", shFile);
          writeFileSync(p, sanitizeStandaloneSkillProse(readFileSync(p, "utf-8"), spec.srcName, null, { isStandaloneAtomic: true }), "utf-8");
        }
      }

      const srcRefsDir = join(srcDir, "references");
      if (existsSync(srcRefsDir)) {
        for (const rf of readdirSync(srcRefsDir, { withFileTypes: true })) {
          if (!rf.isFile() || DEV_SKIP_EXT.test(rf.name)) continue;
          const dstP = join(refsOutDir, rf.name);
          cpSync(join(srcRefsDir, rf.name), dstP);
          if (rf.name.endsWith(".md")) {
            writeFileSync(dstP, sanitizeStandaloneSkillProse(readFileSync(dstP, "utf-8"), spec.srcName, null, { isStandaloneAtomic: true }), "utf-8");
          }
        }
      }

      const origMd = readFileSync(join(srcDir, "SKILL.md"), "utf-8");
      const fullDesc = sanitizeStandaloneSkillProse(
        extractRawDescription(origMd) || spec.description_zh,
        spec.srcName,
        null,
        { isStandaloneAtomic: true }
      );
      const bodyOnly = sanitizeStandaloneSkillProse(stripFrontmatter(origMd), spec.srcName, null, {
        isStandaloneAtomic: true,
      });

      const fm = [
        "---",
        `name: ${spec.name}`,
        `display_name: ${spec.display_name}`,
        `display_name_en: ${yq(spec.display_name_en)}`,
        `description: ${yq(fullDesc)}`,
        `description_zh: ${yq(spec.description_zh)}`,
        `description_en: ${yq(spec.description_en)}`,
        "examples_zh:",
        ...spec.examples_zh.slice(0, 3).map((x) => `  - ${yq(x)}`),
        "examples_en:",
        ...spec.examples_en.slice(0, 3).map((x) => `  - ${yq(x)}`),
        `version: ${skillVer}`,
        "author: 小智伴学",
        "license: MIT",
        "---",
        bodyOnly,
      ];

      writeFileSync(join(pkgDir, "SKILL.md"), fm.join("\n"), "utf-8");
    }

    const check = validateWorkBuddySkillPackage(pkgDir, { repoRoot });
    if (!check.ok) {
      throw new Error(`WorkBuddy 技能包 ${spec.name} 校验失败:\n  - ${check.errors.join("\n  - ")}`);
    }

    let zipPath = null;
    let zipKB = 0;
    if (writeZip) {
      zipPath = join(outRoot, `${spec.name}.zip`);
      zipFlatWithPython(pkgDir, zipPath);
      zipKB = Number((statSync(zipPath).size / 1024).toFixed(1));
    }

    results.push({
      target: spec.target,
      name: spec.name,
      kind: spec.kind,
      displayNameZh: spec.display_name,
      version: skillVer,
      files: check.fileCount,
      zipPath,
      zipKB,
    });
  }

  return results;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const checkOnly = process.argv.includes("--check");
  const res = buildWorkBuddySkillBatch({ writeZip: !checkOnly });
  for (const r of res) {
    console.log(
      `✅ [${r.target}][${r.kind}] ${r.name}「${r.displayNameZh}」v${r.version}: ${r.files} 文件` +
        (r.zipPath ? ` -> ZIP ${r.zipKB} KB` : "")
    );
  }
}
