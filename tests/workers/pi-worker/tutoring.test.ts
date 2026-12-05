import assert from 'node:assert/strict';
import test from 'node:test';
import {
  tutoringScope,
  tutoringTurn,
  presentTutoringReply,
} from '../../../server/workers/engines/pi/tutoring.js';
import { fixture, stream } from '../../fixtures/workers/pi-worker/worker.fixture.js';

const question = '我把 4(y−3) 展开成 4y−3。我只想要一个能让我自己改过来的问题，可以吗？';
const envelope = (content: string, fields: object = {}) => JSON.stringify({ content, ...fields });

test('teaching modes follow the current turn, the original classroom and an explicitly saved review topic', () => {
  assert.equal(tutoringScope(envelope(question)), undefined);
  const group = tutoringScope(envelope(question, { tutoringGroup: true }));
  assert.equal(tutoringTurn(group, envelope(question))?.mode, 'hint');
  assert.equal(tutoringTurn(group, envelope('Please give me a nudge.'))?.mode, 'hint');
  assert.equal(tutoringTurn(group, envelope('不要只给提示，我想看完整讲解。')), undefined);
  assert.equal(
    tutoringTurn(
      group,
      envelope('Actually, please explain the full solution.', { inputId: 'next' }),
    ),
    undefined,
  );
  for (const content of [
    '我是家长，请帮孩子生成 Word 练习册。',
    '上传的附件里有一道题，我该怎么问孩子？',
    'Please help my child make a worksheet.',
    'What does the word hint mean?',
    '请解释这个提示的含义。',
    '我是家长，孩子这周的数学作业有哪些？',
  ]) {
    assert.equal(tutoringTurn(group, envelope(content)), undefined, content);
  }
  assert.equal(
    tutoringTurn(
      group,
      envelope(
        '我是家长，这次只有三分钟。还没看到孩子的订正。能给我一句可以直接问的话，一个可以观察的表现，和什么时候可以收工吗？',
      ),
    )?.mode,
    'parent',
  );
  const family = tutoringTurn(
    group,
    envelope('我是家长，应该怎么问孩子？', {
      history: [
        { role: 'user', content: '我把 4(y−3) 展开成 4y−3。' },
        { role: 'assistant', content: '上次你已经掌握了 7(x+9) 的方法。' },
      ],
    }),
  )!;
  assert.match(presentTutoringReply('bad format', family), /4\(y−3\)/);
  assert.doesNotMatch(presentTutoringReply('bad format', family), /7\(x/);
  const parent = tutoringTurn(
    group,
    envelope('As a parent, how can I help my child work through this problem?'),
  )!;
  const reply = presentTutoringReply(
    '{"question":"What step did you try?","observe":"You already mastered the solution.","stop":"The answer is 12."}',
    parent,
  );
  assert.match(reply, /What step did you try/);
  assert.doesNotMatch(reply, /mastered|answer is/i);
  assert.equal(tutoringTurn('routine', envelope('Prepare a report.')), undefined);
  assert.equal(
    tutoringTurn('routine', envelope('Review topic: fractions\nGive an exercise'))?.mode,
    'review',
  );
});

test('real Pi child withholds unreviewed text and delivers one problem-specific hint', async () => {
  const f = await fixture((_body, res) =>
    stream(res, '上次你已经掌握了，代入 y=1 试试。结果是−12。现在再做 4(y−7)。'),
  );
  try {
    f.input.prompt = envelope(question, { tutoringGroup: true });
    f.input.tools = [
      {
        name: 'workspace_read',
        description: 'Read the selected file',
        parameters: { type: 'object', properties: {} },
      },
    ];
    f.send(f.input);
    await f.until(() => f.events.some((e) => e.type === 'settled'), 'tutoring turn ended', 40_000);
    assert.equal(f.events.find((e) => e.type === 'settled').status, 'completed');
    assert.match(JSON.stringify(f.requests[0].messages), /one short, concrete guiding question/);
    assert.ok(
      f.requests[0].tools.some(
        (tool: { function: { name: string } }) => tool.function.name === 'workspace_read',
      ),
    );
    assert.ok(JSON.stringify(f.requests[0].messages).includes(f.input.systemPrompt));
    const text = f.events
      .filter((e) => e.event?.message?.role === 'assistant')
      .flatMap((e) => e.event.message.content.map((p: { text: string }) => p.text));
    assert.equal(text.length, 1);
    assert.match(text[0], /4\(y−3\).*哪些项？/);
    assert.doesNotMatch(text[0], /掌握|−12|4\(y−7\)/);
  } finally {
    await f.close();
  }
});

test('queued ordinary explanations start fresh and see only the delivered hint', async () => {
  let release: (() => void) | undefined;
  const f = await fixture((_body, res, count) => {
    if (count === 1)
      release = () => stream(res, 'SECRET DISCARDED DRAFT. Last time you mastered everything.');
    else stream(res, 'Requested explanation with several steps.');
  });
  try {
    f.input.prompt = envelope(question, { tutoringGroup: true });
    f.send(f.input);
    await f.until(() => !!release, 'first teaching turn started', 40_000);
    f.send({
      type: 'follow_up',
      runId: f.input.runId,
      inputId: 'next',
      text: envelope('Now give me a full explanation.', { inputId: 'next' }),
    });
    release!();
    await f.until(() => f.events.some((e) => e.type === 'settled'), 'follow-up delivered', 40_000);
    assert.equal(f.requests.length, 2);
    assert.ok(!JSON.stringify(f.requests[1].messages).includes('DISCARDED DRAFT'));
    assert.ok(
      !JSON.stringify(f.requests[1].messages).includes('one short, concrete guiding question'),
    );
    assert.ok(JSON.stringify(f.requests[1].messages).includes('哪些项'));
    assert.ok(
      f.events.some(
        (e) => e.event?.message?.content?.[0]?.text === 'Requested explanation with several steps.',
      ),
    );
  } finally {
    await f.close();
  }
});

test('scheduled review can retain a new exercise and drops background narration or an answer key', () => {
  const task = tutoringTurn('routine', envelope('复习主题: 去括号\n在本群出一道练习'))!;
  const review = presentTutoringReply(
    JSON.stringify({ exercise: '试着展开 5(a−1)。', ask: '你准备先写哪一步？' }),
    task,
  );
  assert.equal(review, '试着展开 5(a−1)。\n你准备先写哪一步？');
  const fallback = presentTutoringReply(
    JSON.stringify({
      exercise: '家长已掌握陪练方法。试着展开 5(a−1)。',
      ask: '常数项的结果为 −5。',
    }),
    task,
  );
  assert.match(fallback, /展开 .+哪一步/);
  assert.doesNotMatch(fallback, /掌握|−5/);
  const repeated = tutoringTurn(
    'routine',
    envelope('复习主题: 去括号\n在本群出一道练习', {
      history: [
        { role: 'assistant', content: '试着展开 3(z−4)。你准备先写哪一步？' },
        { role: 'assistant', content: '试着展开 5(a−1)。你准备先写哪一步？' },
      ],
    }),
  )!;
  const fresh = presentTutoringReply(
    JSON.stringify({ exercise: '展开 5(a - 1)。', ask: '你会先写哪一步？' }), repeated,
  );
  assert.match(fresh, /4\(z−4\)/);
  assert.doesNotMatch(fresh, /掌握|5\(a/);
  assert.equal(repeated.previousAttempt, undefined);
  const en = tutoringTurn('routine', envelope('Review topic: fractions\nUse one exercise'))!;
  assert.match(presentTutoringReply('Here is an answer key.', en), /quarter.*sixth/);
  assert.equal(
    tutoringTurn('routine', envelope('Review topic: fractions\nCreate a Word document')),
    undefined,
  );
});

test('the current learner’s example controls the hint and guardian notes cannot encode its solution', () => {
  const previous = [{ role: 'user', content: '我把 4(y−3) 写成 4y−3。' }];
  const current = tutoringTurn(
    'group',
    envelope('我把 6(2x+1) 展开成 12x+1。只给我一个提示。', { history: previous }),
  )!;
  const wrong = presentTutoringReply(
    '{"question":"在 4(y−3) 里，括号外的数要乘哪些项？"}',
    current,
  );
  assert.match(wrong, /6\(2x\+1\)/);
  assert.doesNotMatch(wrong, /4\(y/);
  const parent = tutoringTurn(
    'group',
    envelope('我是家长，刚才那一步应该怎么问孩子？', {
      history: [...previous, { role: 'user', content: current.content }],
    }),
  )!;
  const advice = presentTutoringReply(
    JSON.stringify({
      question: '你会指着原式说明自己先算了什么吗？',
      observe: '看孩子能否指出第二项是+6，并把答案改为12x+6。',
      stop: '孩子写对12x+6时，即可收工。',
    }),
    parent,
  );
  assert.match(advice, /逐项说明/);
  assert.doesNotMatch(advice, /\+6|12x|4\(y/);
  const reading = tutoringTurn(
    'group',
    envelope('新题：作者写“搓着湿袖口”。只给我一个提示。', { history: previous }),
  )!;
  assert.match(presentTutoringReply('bad format', reading), /搓着湿袖口/);
  const draft = tutoringTurn(
    'group',
    envelope('我写“父亲很坚强”，老师说缺少文本依据。课文写的是他停在门口搓着湿袖口。请给我一个问题。'),
  )!;
  const grounded = presentTutoringReply(
    '{"question":"搓着湿袖口是在进门之前还是之后？"}',
    draft,
  );
  assert.match(grounded, /原文.*动作或词/);
  assert.doesNotMatch(grounded, /「父亲很坚强」/);
});
