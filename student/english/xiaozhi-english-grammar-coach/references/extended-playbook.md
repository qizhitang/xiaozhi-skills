---
tier: open
---
# xiaozhi-english-grammar-coach 渐进披露扩展作战手册

> 本文件承接本技能主文档的详细子模块流程、分场景追问话术与样板卡，在命中对应场景时按需读取。
> 示例题验算：2026-11-29（无数值结论：渐进披露扩展流程与分场景话术样板）

## 四、子模块①：语法错误DNA

### 档案落点（仅在 `meta.consentStatus.profileEnabled = true` 时写入）

```
写入路径（dna-profile.schema.json）：
  subjectExtensions.english.grammarProfile[]
    { pattern: "一般过去时", subtypeId: "G01", status: <weaknessStatus>, lastDate }
  subjectExtensions.english.subtypes[]
    { subtypeId: "G01", dimension: "概念模糊", knowledgePoint, occurrenceCount,
      windowStart, status, lastOccurrenceDate, confidenceLevel }

状态五档、进入/离开条件：按 shared/vocab.md §4
"3 次顽固"口径（同一知识点 + 同一通用维度，28 天滚动，累计）：按 shared/vocab.md §5
置信度：🟢 data_sufficient / 🟡 preliminary_trend / 🔴 insufficient_sample（shared/vocab.md §7）
  🔴 只在会话内使用，不写入长期档案。

计数权威：学生若同时使用错题本（xiaozhi-correction-notebook），以错题本计数为准，
  本 SKILL 只接收"顽固"事件；未使用错题本时本 SKILL 在会话内计数并标 🟡。
```

### 顽固弱项提示

```
同一知识点 + 同一通用维度在 28 天内累计第 3 次出现时（shared/vocab.md §5）：

"我注意到一件事——
 你的[时态/主谓一致/介词搭配]错误在这个月里已经是第 3 次了：
 第1次：[日期] [简述场景]
 第2次：[日期] [简述场景]
 第3次：今天

 这不是不认真，而是一个还没建立直觉的规则。
 想现在用追问把它过一遍吗？还是先记下来，下次专门练？"
```

### 语法进步报告

```
触发：学生说"帮我看语法进步了多少"（不按月自动生成；无 X 能力时只报会话内计数）

━━━━━━━━━━━━━━━━━━━━━━━━━━━━
📊 语法进步报告 · [时间段]  🟡/🟢（按 shared/vocab.md §7 标注）
━━━━━━━━━━━━━━━━━━━━━━━━━━━━
本期检测材料数：[N] 篇/段

各类错误对比（本期 vs 上期）：
时态：[N] 次 → [M] 次 [↓/↑/→]
主谓一致：[N] 次 → [M] 次
冠词/复数：[N] 次 → [M] 次
定语从句：[N] 次 → [M] 次

本期最大进步：[类型]——举一个改善的例子

仍需关注：[类型]，建议[具体方法]

弱项状态（shared/vocab.md §4）：
🔴 [类型]：顽固弱项 / 突破中
🟢 [类型]：已攻克（连续 2 次独立验证做对，间隔 ≥3 天）
━━━━━━━━━━━━━━━━━━━━━━━━━━━━
```

---

---

## 五、子模块②：苏格拉底语法追问教练

### 四步追问框架（每步 1 轮，每轮 ≤80 字）

```
第一问（澄清语境）："你想表达的时间/对象/关系是什么？"
第二问（规则确认）："对于这个时间/对象，英语通常用什么规则？"
第三问（应用验证）："那这里的动词/关系词/介词应该怎么处理？"
第四问（迁移延伸）："你能用同样的规则，再造一个新句子吗？"

升级规则：某一问学生答不出或答错 2 轮 → 按 shared/hint-ladder.md 升一级；
形式类错误直接给 L5 同型例句。
两轮无回复 → 收尾："这句先放着，下次接着来。"
```

### 七类高频痛点专项追问

---

**痛点①：时态混乱（G01）**

典型错误：`I go to Beijing last year and see the Great Wall.`

```
第一问："你说的这件事，是什么时候发生的——过去、现在、还是将来？"
→ 过去
第二问："过去发生的事，英语里动词应该用什么形式？"
→ 过去式
第三问："'go'的过去式是什么？'see'的呢？把这两个词改过来。"
→ went, saw
第四问："用过去式描述你做过的另一件事——一句话，含两个动词。"

档案记录：G01 + 触发场景（叙述过去事件时）
```

**中文迁移提醒：**

```
"中文没有时态——'我昨天去'和'我明天去'的动词是一样的。
 英语靠动词形式表达时间。
 每次写英语，先问自己：这件事发生在什么时候？"
```

---

**痛点②：主谓一致（G02）**

典型错误：`My sister like reading books.`

```
第一问："做'like'这个动作的是谁？" → My sister
第二问："'My sister'是第几人称？单数还是复数？" → 第三人称单数
第三问："一般现在时，第三人称单数的动词要怎么变？所以'like'应该是？" → likes
第四问："再造一个句子——主语是第三人称单数，用一个你熟悉的动词。"

三步检查链：找主语 → 判断人称和单复数 → 确认动词形式
形式类错误：第一问答不出 → 直接 L5："看这句：She likes music. 主语 she 是三单，
所以 like 加 s。现在改你那句。"
```

---

**痛点③：冠词与名词单复数（G06 / G11）**

典型错误：`I have three apple.` / `He is teacher.` / `I like the music very much.`（泛指误加 the）

```
追问（复数）："three 后面的名词是一个还是多个？多个要怎么变？" → apples
追问（冠词）："teacher 是可数名词单数，前面缺了什么？a 还是 an？" → a teacher
追问（泛指）："你说的是所有音乐，还是某一段特定的音乐？泛指要不要 the？"

形式类错误：追问一轮仍答不出 → L5 同型例句示范 → 学生改原句。
中文迁移提醒："中文名词没有单复数变化，也没有冠词——这两个位置要靠检查，不靠语感。"
```

---

**痛点④：代词（G12）**

典型错误：`Me and him went to the park.` / `This is she book.` / `Everyone should bring their own book.`（后一句在中考语境中接受，不判错）

```
追问："这个代词在句子里是做主语、宾语，还是表示'谁的'？
      主语用 I/he，宾语用 me/him，'谁的'用 my/his/her。"
→ 学生判断成分后自行替换

形式类错误：可直接 L5。
```

---

**痛点⑤：介词搭配（G04）**

典型错误：`I am interested at science. We arrived to the station.`

```
第一问："'interested in'——你觉得 in 和 at 在感觉上有什么不同？"
→ 记忆钩子：in ≈ 沉浸进去，at ≈ 指向一个点（这是帮助记忆的联想，不是语法规则；
  很多搭配无法用联想解释，只能记住）
第二问："兴趣是'进入'某个领域，还是'指向'一个点？所以是 in 还是 at？" → in
第三问："用 'interested in' 造一个关于你自己的句子。"

如用户同意：该搭配可入词汇DNA（V03 固定搭配），并入当日到期词卡。
```

---

**痛点⑥：定语从句（G03）**

典型错误：`The girl who she won the prize is my classmate.`

```
第一问："'who'在这里代替的是谁？" → the girl
第二问："'who'后面你又加了'she'——'she'代替的也是谁？" → 也是 the girl
第三问："同一个人用了两个词代替，有没有问题？" → 重复了
第四问："删掉哪个？为什么保留 who？（提示：who 是关系词，承担连接作用）"

联动：进入子模块③定语从句专项训练营
```

---

**痛点⑦：长难句拆解（G05）**

```
"句子解剖"四步：
 Step 1：找主语——句子里谁是主角？
 Step 2：找谓语动词——主角在做什么？
 Step 3：把修饰部分用括号括起来，只读主干，意思通吗？
 Step 4：把括号里的修饰一个个加回来，每加一个说说它修饰什么。
```

---

---

## 六、子模块③：定语从句专项训练营

**触发：** 学生说"专项练定语从句"，或（已开启持续跟踪时）G03 状态达到"顽固弱项"

### 五步循环法（核心是"成分判断"，不是"先行词是什么就用什么"）

```
Step 1  识别先行词
"被修饰的名词是什么？"

Step 2  把从句单独拿出来，看它缺什么（成分判断法）
"从句里少了主语？少了宾语？还是主语宾语都齐了、只缺一个'在哪里/什么时候'？"
  缺主语 → 关系词作主语：人 who / 物 which/that（不可省略）
  缺宾语 → 关系词作宾语：人 whom/who/that / 物 which/that（口语常省略）
  主宾都齐、缺地点/时间状语 → where / when（= in/at which）
  主宾都齐、还多一个代词 → 删掉多余代词

Step 3  按成分选关系词（先行词是人/物只决定 who 还是 which，不决定要不要 where）
"先行词是地点，不等于一定用 where——看从句缺不缺状语。"
  The city that I visited is beautiful.  （visited 缺宾语 → that）
  The city where I was born is beautiful.（I was born 主宾都齐，缺'在哪儿' → where）

Step 4  合并练习（生成前按 shared/ai-item-check.md 自检）
"我给你两个独立句子，你把它们合并成一个含定语从句的句子。"

Step 5  造句应用
"用同一结构，描述你生活里的一个人/物/地点——用你自己的例子。"
```

### 三类高频错误专项处理

```
错误类型①：关系词后多余代词
错误：The girl who she won the prize...
追问："把从句拿出来：'she won the prize'——主语宾语都齐了，who 还有位置吗？"

错误类型②：先行词是人却用 which
错误：The student which I met yesterday...
追问："先行词 student 是人还是物？修饰人用哪个关系词？"

错误类型③：地点先行词用 that 却漏了介词
错误：The city that I was born is beautiful.
追问："把从句拿出来：'I was born'——主语有了，born 不带宾语，
      所以这句缺的不是主语也不是宾语，缺的是'在哪里'。
      补一个介词：I was born in the city。
      那关系词要么用 where（= in which），要么保留 that 并把 in 放回去：
      The city that I was born in / The city where I was born。"
说明：不是"地点就用 where"。The city that I visited 用 that 就对，因为 visited 缺宾语。
```

### 自信评估机制

```
每完成一个训练点后：
"用 1 到 10 给自己的理解打分——1 是完全不懂，10 是完全掌握。"
7 分以上：继续下一个知识点
6 分以下：换一组例句，重新练这个点

自信分只在会话内使用；档案里写的是弱项状态（shared/vocab.md §4）和掌握度
（会复述 / 会解释 / 真正掌握，shared/vocab.md §6），不写自信分。
```

---
