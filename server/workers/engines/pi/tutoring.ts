type TutoringMode = 'hint' | 'parent' | 'review';
export type TutoringTurn = {
  mode: TutoringMode;
  content: string;
  chinese: boolean;
  previousAttempt?: string;
  previousTeacherPosts?: string;
};

function envelope(text: string) {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

export function tutoringScope(initial: string): 'group' | 'routine' | undefined {
  const data = envelope(initial);
  if (data?.tutoringGroup === true) return 'group';
  if (data?.tutoringRoutine === true) return 'routine';
}

export function tutoringTurn(
  scope: ReturnType<typeof tutoringScope>,
  message: string,
): TutoringTurn | undefined {
  if (!scope) return;
  const data = envelope(message);
  const content = data?.content;
  if (typeof content !== 'string' || !content.trim()) return;
  const chinese = /[\u3400-\u9fff]/u.test(content);
  const previousAttempt = Array.isArray(data.history)
    ? data.history
        .findLast(
          (item: { role?: string; content?: unknown; attachment?: unknown }) =>
            item?.role === 'user' &&
            !item.attachment &&
            typeof item.content === 'string' &&
            /我(?:把|算|写|选|试|猜|列式|的想法)|\bI (?:got|added|expanded|tried|think|chose|wrote|used)\b/i.test(
              item.content,
            ),
        )
        ?.content.slice(0, 500)
    : undefined;
  if (Array.isArray(data.history) && data.history.at(-1)?.attachment && scope !== 'routine') return;
  // A family member's job can involve files, model-generated media, research or a full explanation.
  // Formatting a short coaching turn must never capture these other workflows.
  if (
    /(?:文档|练习册|试卷|教案|备课|计划表|文件|附件|图片|图像|动画|视频|海报|课件|录音|下载|搜索|联网|生成|导出|上传|截图|如图|图中)|\b(?:docx?|word document|pdf|pptx?|xlsx?|worksheet|workbook|image|video|attachment|attached|audio|search|file|export|lesson plan)\b/i.test(
      content,
    )
  )
    return;
  if (scope === 'routine' && !data.inputId) {
    const topic = /^(?:复习主题|Review topic)[:：]\s*([^\n]+)\n/i.exec(content);
    if (topic) {
      const previousTeacherPosts = Array.isArray(data.history)
        ? data.history
            .filter((entry: { role?: string; content?: unknown }) => entry?.role === 'assistant' && typeof entry.content === 'string')
            .map((entry: { content: string }) => entry.content)
            .join('\n')
        : '';
      return { mode: 'review', chinese, content: topic[1].trim(), previousAttempt, previousTeacherPosts };
    }
    return;
  }
  if (
    /(?:不要|别|不必)(?:只|仅).{0,10}(?:提示|问题)|(?:don't|do not) just give|(?:详细|完整)(?:讲解|解答|说明)|(?:请|给我)(?:详细)?解释|full (?:solution|explanation)|\bexplain (?:the|this|in detail)\b/i.test(
      content,
    )
  )
    return;

  const coaching =
    /(?:怎么|如何|怎样)(?:陪(?:练|孩子)|引导|问(?:孩子|他|她)?)|(?:我|家长)(?:可以|应该|该|能)(?:怎么|怎样|如何)?问|一句.{0,10}(?:问孩子|可以(?:直接)?问|追问)|(?:观察.{0,8}(?:进步|信号|表现)|(?:何时|什么时候).{0,8}(?:停|收工|收尾))|\b(?:what (?:question (?:can|should) I ask|can I ask|should I (?:ask|watch|look))|how (?:can|should|do) I (?:help|guide|coach|ask)|when (?:can|should) (?:we|I) stop)\b/i;
  const caregiver = /家长|陪练|陪孩子|孩子|my child|parent|my (?:son|daughter)/i;
  if (caregiver.test(content) && coaching.test(content))
    return { mode: 'parent', chinese, content, previousAttempt };
  const hint =
    /(?:只|先|给我|来|想要|能否|能不能|可以).{0,22}(?:提[示点]|线索|引导.{0,8}问|一个.{0,16}问题)|(?:提示一下|给点提示)|(?:不要|别)(?:直接)?(?:告诉我|给我|说出|给出|公布)?答案|\b(?:give me|offer|could I (?:have|get)|I(?:'d like| want| need)|just|only) (?:me )?(?:(?:just |only )?(?:a |one |the |small |single |little |guiding )*)?(?:hint|nudge|question)\b|^\s*(?:hint|nudge)\s*(?:please)?[?!. ]*$|\b(?:without (?:telling|giving) me the answer|don't (?:give|tell) me the answer)\b/i;
  if (hint.test(content)) return { mode: 'hint', chinese, content, previousAttempt };
}

export function tutoringFormat(turn: TutoringTurn) {
  const shape = {
    hint: 'Return JSON with just "question": one short, concrete guiding question about the first error in the current problem. Ask for one mental action and stop. When the learner needs textual evidence, ask for a specific word, action, or passage supporting their interpretation. No praise, introduction, second hint, variation, or solution.',
    parent:
      'Return JSON with "question" (one open question the parent can read aloud about the current step) and "focus" (one of distribution, units, evidence, explanation). A child is reading the same chat, so omit answers and leading questions. The app supplies the observation and stopping point.',
    review:
      'Return JSON with "exercise" (one new short problem on the review topic suitable for this class) and "ask" (one request for the student’s first step). Use only a student’s actual attempt for personalization. Show the exercise itself, with no solution, second task, answer key, or progress report.',
  };
  return (
    '\nFor this reply, respond in the learner’s language. Teacher demonstrations are not student work. ' +
    shape[turn.mode]
  );
}

const unsupported =
  /(?:上次你|已经?(?:掌握|学会|学懂)|已经会|掌握了|根据.*(?:历史|技能)|思考过程|正确答案|正确结果|答案(?:是|为)|you (?:already |previously )?(?:mastered|learned)|last time you|you already know|the answer is|based on (?:the|our) (?:history|skill))/i;

function short(value: unknown, limit: number): value is string {
  return (
    typeof value === 'string' &&
    !!value.trim() &&
    value.length <= limit &&
    !/[\n\r`{}<>;]/.test(value) &&
    !unsupported.test(value)
  );
}

function newNumbers(value: string, source: string) {
  const allowed = new Set(source.match(/\d+(?:\.\d+)?/g));
  return (value.match(/\d+(?:\.\d+)?/g) ?? []).some(
    (number) => !allowed.has(number) && number !== '0' && number !== '1',
  );
}

// Use a past student attempt only when the speaker is referring back. A new problem always wins.
function evidence(turn: TutoringTurn) {
  const hasNewWork =
    /[=＝]|[\d\w][（(]|[「“"].+?[」”"]|我(?:把|算|写|选|读|认为)|原题(?:是|为)|\b(?:I (?:got|solved|wrote|expanded)|new (?:problem|passage))\b/i.test(
      turn.content,
    );
  if (hasNewWork || !turn.previousAttempt) return turn.content;
  if (
    turn.mode === 'parent' ||
    /(?:刚才|这一步|继续|上一题|previous|earlier|that step)/i.test(turn.content)
  )
    return turn.previousAttempt;
  return turn.content;
}

function suppliedMath(value: string, source: string) {
  const normalized = (text: string) => text.replace(/\s/g, '').replace(/[−–]/g, '-');
  const original = normalized(source);
  const fragments =
    normalized(value).match(/\d+[（(][^()（）？?]{1,60}[）)]|[a-z\d]+[+*×÷-][a-z\d]+|[+-]\d+/gi) ??
    [];
  return fragments.every((part) => original.includes(part));
}

function safeQuestion(value: unknown, turn: TutoringTurn): value is string {
  return (
    short(value, turn.chinese ? 80 : 185) &&
    /^[^?!？！？。;；]+[?？]$/u.test(value.trim()) &&
    !/(?:[a-z]\s*=\s*-?\d|所以|然后|再(?:想|算|试)|并且|isn't (?:it|the answer)|and then|therefore|是不是.+(?:等于|等价))/i.test(
      value,
    ) &&
    !/(?:答案|结果|常数项)(?:应?该?|应该|是不是|就)?(?:是|为|等于)|wouldn.t .* (?:equal|be)|\.\s+[A-Z]/i.test(
      value,
    ) &&
    suppliedMath(value, evidence(turn)) &&
    (!/文本依据|原文依据|textual evidence|evidence (?:for|from) the (?:passage|text)/i.test(evidence(turn)) ||
      /(?:哪|什么|指出|寻找|找出).{0,16}(?:词|句|动作|细节|线索)|(?:词|句|动作|细节|线索).{0,20}(?:支持|体现|看出|说明)|\b(?:word|sentence|gesture|action|phrase|detail|evidence|line)\b/i.test(value)) &&
    !newNumbers(value, evidence(turn))
  );
}

function fallbackQuestion(turn: TutoringTurn) {
  const { chinese } = turn;
  const content = evidence(turn);
  const expression = content.match(/\d+\s*[（(][^()（）\n]{1,42}[）)]/i)?.[0];
  if (expression)
    return chinese
      ? `在 ${expression} 里，括号外的数要分别乘括号里的哪些项？`
      : `In ${expression}, which terms inside the brackets does the outside number multiply?`;
  if (/分母|分数|fraction|denominator/i.test(content))
    return chinese
      ? '你能用同样大小的两张纸，画出题里的两种分法吗？'
      : 'How would you show the two fractions using two equal-sized sheets of paper?';
  // Only quote words explicitly attributed to the passage, never the learner's own draft.
  const quote = content.match(/(?:作者(?:写(?:道|到)?)?|(?:原文|文中|课文|文里)(?:中)?(?:写(?:道|的?是)?|说)?|(?:the )?(?:text|passage|author) (?:says|reads|writes))\s*[:：,，]?\s*[「“"]([^」”"\n]{2,50})[」”"]/iu)?.[1];
  if (quote)
    return chinese
      ? `「${quote}」中的哪个词最能支持你的判断？`
      : `Which word in “${quote}” best supports your reading?`;
  if (/原文|课文|段落|阅读|文中|文本依据|passage|paragraph|textual evidence/i.test(content))
    return chinese
      ? '原文里哪个动作或词最能支持你的判断？'
      : 'Which action or word in the passage best supports your interpretation?';
  return chinese
    ? '你写的第一步用到了题目中的哪个条件？'
    : 'Which detail in the problem did you use for your first step?';
}

function recentlyAsked(exercise: string, history = '') {
  const normalize = (text: string) => text.toLowerCase().replace(/[\s。？?!.，,]/g, '').replace(/[−–]/g, '-');
  const normalized = normalize(exercise);
  const expression = normalized.match(/\d+[(（][^()（）]{1,42}[)）]/)?.[0];
  return normalize(history).includes(expression ?? normalized);
}

export function presentTutoringReply(raw: string, turn: TutoringTurn) {
  const clean = raw.trim().replace(/^\x60{3}(?:json)?\s*|\s*\x60{3}$/gi, '');
  const fields = envelope(clean);
  if (turn.mode === 'review') {
    if (
      short(fields?.exercise, turn.chinese ? 140 : 300) &&
      short(fields?.ask, turn.chinese ? 52 : 140) &&
      !recentlyAsked(fields.exercise, turn.previousTeacherPosts) &&
      !/(?:=\s*-?\d+(?:[。，.!]|$)|答案|所以|结果为|therefore|solution is)/i.test(
        fields.exercise + ' ' + fields.ask,
      ) &&
      !newNumbers(fields.ask, fields.exercise)
    )
      return fields.exercise.trim() + '\n' + fields.ask.trim();
    if (/括号|分配律|分配法则|expand|distribut|bracket/i.test(turn.content)) {
      let coefficient = 3;
      while (recentlyAsked(`${coefficient}(z−4)`, turn.previousTeacherPosts)) coefficient++;
      const exercise = `${coefficient}(z−4)`;
      return turn.chinese
        ? `请试着展开 ${exercise}。你准备先写哪一步？`
        : `Try expanding ${exercise}. What would you write first?`;
    }
    if (/分数|通分|fraction|denominator/i.test(turn.content)) {
      const example = turn.chinese
        ? '一块饼上午吃了四分之一，下午吃了六分之一。一共吃了多少？先说你打算怎样表示这两份。'
        : 'You eat a quarter of a loaf in the morning and a sixth in the afternoon. What fraction did you eat altogether? Start by explaining how to represent both pieces.';
      if (!recentlyAsked(example, turn.previousTeacherPosts)) return example;
      let parts = 3;
      while (turn.previousTeacherPosts?.includes(`1/${parts} + 1/${parts + 1}`)) parts++;
      return turn.chinese
        ? `试着相加 1/${parts} + 1/${parts + 1}。你会怎样画出可以放在一起比较的两份？`
        : `Try adding 1/${parts} + 1/${parts + 1}. How could you draw the two pieces so they can be compared?`;
    }
    const example = turn.chinese
      ? `不看笔记，请用一个自己编的例子说明「${turn.content}」中的一个规则。先说说你会从哪里开始。`
      : `Without looking at your notes, make up an example of one rule in “${turn.content}”. What would your first step be?`;
    if (!recentlyAsked(example, turn.previousTeacherPosts)) return example;
    return turn.chinese
      ? `学「${turn.content}」时，哪两件事最容易弄混？用一个线索说说怎么分辨。`
      : `What two ideas in “${turn.content}” are easy to mix up? Give one clue you would use to tell them apart.`;
  }
  const question = safeQuestion(fields?.question, turn)
    ? fields.question.trim()
    : safeQuestion(clean, turn)
      ? clean
      : fallbackQuestion(turn);
  if (turn.mode === 'hint') return question;
  const source = evidence(turn);
  const focus = /括号|分配|expand|bracket|distribut|\d+\s*[(（]/i.test(source)
    ? 'distribution'
    : /分数|单位|fraction|unit/i.test(source)
      ? 'units'
      : /文中|课文|依据|阅读|passage|evidence/i.test(source)
        ? 'evidence'
        : fields?.focus;
  // Never publish a free-form answer key to a group that includes the learner.
  const cues = {
    distribution: [
      '看孩子能否指着原式，逐项说明自己的计算过程。',
      'Look for your child to point to each term in the original expression and explain their step.',
    ],
    units: [
      '看孩子能否说清自己比较的量用了什么单位。',
      'Listen for your child to explain which unit they used for the comparison.',
    ],
    evidence: [
      '看孩子能否找出原文的一处线索，并说出它怎样支持自己的判断。',
      'Listen for your child to connect one detail in the text to their interpretation.',
    ],
    explanation: [
      '留意孩子能否指出自己的第一步，并说出理由。',
      'Listen for your child to explain their first step in their own words.',
    ],
  };
  const cue: keyof typeof cues =
    focus === 'distribution' || focus === 'units' || focus === 'evidence' ? focus : 'explanation';
  const observe = cues[cue][turn.chinese ? 0 : 1];
  const stop = turn.chinese
    ? '孩子能独立解释这一步，或约好的时间到了，今天就停。'
    : 'Stop when they can explain that step independently or when your agreed time is up.';
  return turn.chinese
    ? `可以这样问：“${question}”\n观察：${observe}\n收尾：${stop}`
    : `Ask: “${question}”\nLook for: ${observe}\nStop when: ${stop}`;
}
