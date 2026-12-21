// 英语语法工作台 · 数据内核（从产品原型精确导出，零手工转录）
// 纯函数 / 纯数据，零 DOM 依赖，Node 可直接单测。

// 近义辨析 8 组 + 易错诊断 + 四级梯度题库（20 题）
export const CONTRASTS = {"现在完成 vs 一般过去": ["I have lost my key.（现在还没找到）", "I lost my key yesterday.（只讲昨天）"], "will vs be going to": ["I'll answer it.（临时决定）", "I'm going to study abroad.（已有计划）"], "一般现在 vs 现在进行": ["I live here.（长期状态）", "I am living here.（暂住）"], "现在完成进行 vs 现在完成": ["have been reading（强调持续）", "have read（强调结果）"], "used to do vs be used to doing": ["I used to smoke.（过去常常，现在不）", "I'm used to getting up early.（习惯于）"], "过去完成 vs 一般过去": ["had done（先发生）", "did（后发生）"], "直接引语 vs 间接引语": ["He said, 'I will come.'", "He said he would come."], "主将从现": ["If it rains, I will stay.（从句一般现在）", "✗ If it will rain…"]}
// 四级题库：识别 → 填空 → 改错 → 产出，每题 [题干, 原形, 答案]
export const EXAM = {"第一关 · 识别（判断时态）": [["She ___ to school every day.", "go", "goes"], ["Look! They ___ football.", "play", "are playing"], ["I ___ my homework already.", "finish", "have finished"], ["He ___ in Beijing since 2020.", "live", "has lived"], ["By the time I arrived, the film ___.", "start", "had started"]], "第二关 · 填空（选择正确形式）": [["If it ___ tomorrow, we will stay home.", "rain", "rains"], ["This book ___ by Lu Xun.", "write", "was written"], ["I ___ him yesterday.", "see", "saw"], ["She said she ___ come the next day.", "will", "would"], ["I ___ (wait) for you for two hours.", "wait", "have been waiting"]], "第三关 · 改错（选出正确形式）": [["He don’t like coffee. → He ___ coffee.", "like", "likes"], ["I have finished it yesterday. → I ___ it yesterday.", "finish", "finished"], ["If I ___ you, I would take it.（表与事实相反）", "am", "were"], ["I am know him. → He ___ him.", "know", "knows"], ["If it will rain, stay home. → If it ___, stay home.", "rain", "rains"]], "第四关 · 产出（选择恰当结构）": [["By Friday I ___ the report.（到周五已完成）", "finish", "will have finished"], ["At 8 tomorrow I ___ on the train.（某时正在进行）", "travel", "will be travelling"], ["If I had known, I ___.（与过去相反）", "come", "would have come"], ["He said he ___ there for ten years by then.（推测持续）", "work", "would have been working"], ["By next June she ___ here for 3 years.（持续到将来某时）", "study", "will have been studying"]]}
export function examCount() { return Object.values(EXAM).reduce((s, a) => s + a.length, 0) }

// 练习选项以「完整答案」为原子，绝不按空格或斜杠拆分。
// 每个答案配 2 个有针对性的干扰项，避免原形/答案去重后退化为单选项。
const QUIZ_DISTRACTORS = {
  'goes': ['go', 'is going'],
  'play': ['plays', 'is playing'],
  'is running': ['runs', 'running'],
  'am cooking': ['cooks', 'is cook'],
  'have / eaten': ['has / ate', 'have / ate'],
  'has lived': ['have lived', 'has live'],
  'have been waiting': ['has waited', 'have waited'],
  'have been building': ['has built', 'have building'],
  'saw': ['seen', 'see'],
  'went': ['go', 'gone'],
  'was watching': ['watched', 'is watching'],
  'was studying': ['studied', 'were studying'],
  'had left': ['has left', 'left'],
  'had known': ['has known', 'knew'],
  'had been working': ['has been working', 'had worked'],
  'had been snowing': ['has snowed', 'had snowed'],
  'will call': ['calls', 'will called'],
  'rains': ['will rain', 'rained'],
  'will be sleeping': ['sleeps', 'will sleep'],
  'will be driving': ['drives', 'will drive'],
  'will have finished': ['will finish', 'have finished'],
  'will have worked': ['will work', 'had worked'],
  'will have been studying': ['will study', 'had been studying'],
  'will have been building': ['will build', 'had been building'],
  'would': ['will', 'would came'],
  'would come': ['will come', 'would came'],
  'would be': ['will be', 'would was'],
  'would be waiting': ['will wait', 'would waited'],
  'would be coming': ['will come', 'would came'],
  'would have finished': ['will finish', 'would finish'],
  'would have been working': ['will be working', 'would worked'],
  'would have been waiting': ['will wait', 'would waited'],
  'are playing': ['play', 'is playing'],
  'have finished': ['has finish', 'finished'],
  'had started': ['has started', 'started'],
  'was written': ['wrote', 'has written'],
  'likes': ['like', 'liked'],
  'finished': ['has finished', 'finishing'],
  'were': ['was', 'are'],
  'knows': ['know', 'knew'],
  'will be travelling': ['travels', 'will travel'],
  'would have come': ['will come', 'would came'],
}

export function practiceOptions(q) {
  const answer = String(q[2] || '').trim()
  const opts = [...new Set([answer, ...(QUIZ_DISTRACTORS[answer] || [q[1]])])].filter(Boolean)
  let h = 0
  for (const c of String(q[0])) h = (h * 31 + c.charCodeAt(0)) >>> 0
  return h % 2 ? opts.reverse() : opts
}
