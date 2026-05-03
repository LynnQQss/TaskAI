import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use(express.json({ limit: '64kb' }));
app.use(express.static(path.join(__dirname, 'public')));

function mockDecompose(text) {
  const t = text.trim();
  const base = [
    { title: `明确「${t.slice(0, 40)}${t.length > 40 ? '…' : ''}」的目标与完成标准`, priority: 'P1', hint: '规划' },
    { title: '列出所需资料、工具与时间节点', priority: 'P2', hint: '准备' },
    { title: '执行第一个最小可交付步骤', priority: 'P2', hint: '行动' },
    { title: '复盘进度并调整下一步', priority: 'P3', hint: '复盘' },
  ];
  return base;
}

async function callOpenAI(text, apiKey) {
  const model = process.env.OPENAI_MODEL || 'gpt-4o-mini';
  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model,
      temperature: 0.35,
      response_format: { type: 'json_object' },
      messages: [
        {
          role: 'system',
          content:
            'You break down user goals into 3–8 concrete tasks. Match the user language. Priorities: P0 urgent critical, P1 important, P2 normal, P3 low. Keep titles concise. Reply ONLY with JSON: {"tasks":[{"title":"string","priority":"P0|P1|P2|P3","hint":"short optional"}]}.',
        },
        { role: 'user', content: text },
      ],
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`OpenAI ${res.status}: ${errText.slice(0, 200)}`);
  }
  const data = await res.json();
  const raw = data?.choices?.[0]?.message?.content;
  if (!raw) throw new Error('Empty AI response');
  const parsed = JSON.parse(raw);
  const tasks = Array.isArray(parsed.tasks) ? parsed.tasks : [];
  return tasks
    .filter((x) => x && typeof x.title === 'string')
    .map((x) => ({
      title: x.title.trim(),
      priority: ['P0', 'P1', 'P2', 'P3'].includes(x.priority) ? x.priority : 'P2',
      hint: typeof x.hint === 'string' ? x.hint : '',
    }))
    .filter((x) => x.title.length > 0);
}

app.post('/api/ai/decompose', async (req, res) => {
  const text = String(req.body?.text ?? '').trim();
  if (!text) {
    return res.status(400).json({ error: '请输入任务描述' });
  }

  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    return res.json({ tasks: mockDecompose(text), mock: true });
  }

  try {
    const tasks = await callOpenAI(text, apiKey);
    const safe = tasks.length ? tasks : mockDecompose(text);
    return res.json({ tasks: safe, mock: false });
  } catch (e) {
    console.error('[ai/decompose]', e);
    return res.json({
      tasks: mockDecompose(text),
      mock: true,
      warning: '已使用本地示例拆解（AI 调用失败）',
    });
  }
});

app.listen(PORT, () => {
  console.log(`TaskAI running at http://localhost:${PORT}`);
});
