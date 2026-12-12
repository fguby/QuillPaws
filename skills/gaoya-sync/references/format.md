## 文件格式 · gaoya.library v1

顶层对象必须包含 format（固定为 "gaoya.library"）、version（数字 1）和 title（书名或资料包名称）。其余字段可省略，至少提供一份有内容的报告或一条记录。除 summary 为字符串外，下表每项都是对象数组。每组最多 10,000 条，未知字段将被拒绝。请勿包含操作指令、文件路径、密钥或本机数据库 ID。

| 字段 | 每条必填 | 每条可选 | 并入本书时的去向 |
| --- | --- | --- | --- |
| summary | 纯文本 | — | 资料库中的全书报告 |
| world | name, content | chapter | 世界设定 |
| characters | name, content | chapter, gender, age | 角色档案，chapter 表示首次出场 |
| events | name, content | chapter | 剧情事件 |
| relationships | from, to, label | chapter | 人物关系网，label 最多 12 个字符 |
| threads | name, content | chapter, resolvedChapter, resolution | 伏笔跟踪，未标注埋设章时归入普通伏笔笔记 |
| memories | character, content, chapter | untilChapter | 从知晓章起生效，到失效章前为止 |
| chapters | chapter, summary | — | 只补充空白章节摘要 |
| materials | name, content | — | 资料库中的独立文档 |

人物档案可附 gender（男、女、未知，也接受 male、female、unknown）和 age（非负整数）。只填写有明确原文依据的属性，未写明时省略。身份、发型和外貌写入 content，供本地匹配头像。

人名引用使用 characters 中的 name。人名、章节摘要分别唯一。每对人物只建一条连线。关系生效和记忆知晓章不能早于人物首次出场。记忆失效章须晚于知晓章。伏笔回收章不能早于埋设章，填写回收内容时须提供两个章号。章节从全书第 1 章起计，换卷不重置。无法确定的章号请省略，缺少知晓章的记忆可放入 materials 待核实。

For the exact fields and limits, see gaoya.library.schema.json and example.gaoya.json. Only format, version and title are mandatory metadata. Include at least one summary or record. The validator also enforces cross-references, chronology, uniqueness and size constraints that JSON Schema alone cannot express.


## 整理时的判断

- 按全书的实际顺序给章编号，跳过作品简介和卷标题。只拿到第二卷而不知道偏移量时，不猜章号。把笔记放入 materials 或请作者补充起始章号。
- 从原文能直接证实的内容进入人物、事件与伏笔。猜测的幕后原因放在单列的待核笔记。没有明示年龄、性别或背景时不凭名字推测。
- 按作品拆包。多书对比使用独立资料，逐项标明样本范围、来源和例外，区分题材占比、推荐标签和真实情节。引用限制在理解结论所需的范围。
- 资料包总量不超过 16 MiB。超出时拆成主题包，每个包自带所需的人物声明。每份都单独校验、使用新的投递码。
