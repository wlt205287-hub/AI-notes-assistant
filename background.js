const DEFAULT_CONFIG = {
  notionToken: "",
  notionDatabaseId: "",
  aiProvider: "deepseek",
  aiApiKey: "",
  aiEndpoint: "https://api.deepseek.com/chat/completions",
  aiModel: "deepseek-chat",
  aiSystemPrompt: ""
};

const CATEGORY_PROPERTY_NAME = "Category";
const TAGS_PROPERTY_NAME = "Tags";
const DEFAULT_SYSTEM_PROMPT = "你是一个擅长知识管理的学习笔记助手。请只输出纯文本，不要使用 Markdown 标记，不要使用 **、#、``` 等格式符号。";

chrome.runtime.onInstalled.addListener(function () {
  console.log("AI 回答保存到 Notion 插件已安装");
});

chrome.runtime.onMessage.addListener(function (message, sender, sendResponse) {
  if (!message || !message.type) {
    return false;
  }

  if (message.type === "SUMMARIZE_AI_NOTE") {
    handleSummarizeAiNote(message.payload)
      .then(function (result) {
        sendResponse({
          success: true,
          title: result.title,
          category: result.category,
          tags: result.tags,
          summary: result.summary
        });
      })
      .catch(function (error) {
        console.error("生成 AI 笔记摘要失败：", error);
        sendResponse({
          success: false,
          error: error.message || "总结失败，请稍后重试。"
        });
      });

    // MV3 Service Worker 异步调用 sendResponse 时必须返回 true，保持消息通道打开。
    return true;
  }

  if (message.type === "SAVE_CONFIRMED_AI_NOTE") {
    handleSaveConfirmedAiNote(message.payload)
      .then(function (result) {
        sendResponse({
          success: true,
          summary: result.summary
        });
      })
      .catch(function (error) {
        console.error("保存 AI 笔记失败：", error);
        sendResponse({
          success: false,
          error: error.message || "保存失败，请稍后重试。"
        });
      });

    // MV3 Service Worker 异步调用 sendResponse 时必须返回 true，保持消息通道打开。
    return true;
  }

  if (message.type === "SAVE_AI_NOTE") {
    handleLegacySaveAiNote(message.payload)
      .then(function (result) {
        sendResponse({
          success: true,
          summary: result.summary
        });
      })
      .catch(function (error) {
        console.error("保存 AI 笔记失败：", error);
        sendResponse({
          success: false,
          error: error.message || "保存失败，请稍后重试。"
        });
      });

    // 保留旧消息兼容，避免旧 content script 未刷新时无法保存。
    return true;
  }

  return false;
});

async function handleSummarizeAiNote(payload) {
  const config = await getConfig();
  validateConfig(config);
  validatePayload(payload);

  const question = sanitizeOriginalText(payload.question || "");
  const summaryMode = normalizeSummaryMode(payload.summaryMode);
  const summary = sanitizeNoteText(await summarizeText(payload.text, question, summaryMode, config));
  const originalText = sanitizeOriginalText(payload.text);
  const title = createContentTitle(summary, question || originalText);
  const category = createCategory(summary, question + "\n" + originalText);
  const fallbackTags = createTags(summary, question + "\n" + originalText, payload.source, category);
  const tags = await predictTagsWithAi({
    config: config,
    question: question,
    text: originalText,
    summary: summary,
    fallbackTags: fallbackTags
  });

  return {
    title: title,
    category: category,
    tags: tags,
    summary: summary
  };
}

async function predictTagsWithAi(context) {
  let response;

  try {
    response = await fetch(context.config.aiEndpoint || DEFAULT_CONFIG.aiEndpoint, {
      method: "POST",
      headers: {
        "Authorization": "Bearer " + context.config.aiApiKey,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model: context.config.aiModel || DEFAULT_CONFIG.aiModel,
        messages: [
          {
            role: "system",
            content: "你是一个笔记标签生成器。请只返回 JSON 字符串数组，不要解释，不要使用 Markdown。"
          },
          {
            role: "user",
            content: [
              "请根据以下内容预测 1 到 3 个简短标签。",
              "要求：",
              "1. 每个标签不超过 8 个中文字符或 20 个英文字符。",
              "2. 标签应概括主题，不要使用“总结”“笔记”“内容”等泛词。",
              "3. 只返回 JSON 数组，例如：[\"算法\", \"哈希表\"]。",
              "",
              "用户问题：",
              context.question || "无",
              "",
              "知识点总结：",
              context.summary,
              "",
              "原始文本：",
              limitPromptText(context.text, 1800)
            ].join("\n")
          }
        ],
        temperature: 0.2
      })
    });
  } catch (error) {
    console.warn("AI 标签预测请求失败，使用本地标签：", error);
    return context.fallbackTags;
  }

  if (!response.ok) {
    console.warn("AI 标签预测失败，状态码：", response.status);
    return context.fallbackTags;
  }

  try {
    const data = await response.json();
    const content = data &&
      data.choices &&
      data.choices[0] &&
      data.choices[0].message &&
      data.choices[0].message.content;
    const predictedTags = parsePredictedTags(content);

    if (predictedTags.length === 0) {
      return context.fallbackTags;
    }

    return mergeTags(predictedTags, context.fallbackTags).slice(0, 5);
  } catch (error) {
    console.warn("AI 标签预测解析失败，使用本地标签：", error);
    return context.fallbackTags;
  }
}

function parsePredictedTags(content) {
  const rawContent = sanitizeNoteText(content || "");
  const jsonText = extractJsonArrayText(rawContent);

  if (!jsonText) {
    return [];
  }

  try {
    const parsed = JSON.parse(jsonText);

    if (!Array.isArray(parsed)) {
      return [];
    }

    return normalizeTags(parsed).filter(function (tag) {
      return tag.length <= 20 && !/^(总结|笔记|内容|知识点)$/.test(tag);
    }).slice(0, 3);
  } catch (error) {
    return [];
  }
}

function extractJsonArrayText(text) {
  const startIndex = text.indexOf("[");
  const endIndex = text.lastIndexOf("]");

  if (startIndex === -1 || endIndex === -1 || endIndex <= startIndex) {
    return "";
  }

  return text.slice(startIndex, endIndex + 1);
}

function mergeTags(primaryTags, fallbackTags) {
  return primaryTags.concat(fallbackTags || []).filter(function (tag, index, allTags) {
    return tag && allTags.indexOf(tag) === index;
  });
}

function limitPromptText(text, maxLength) {
  const safeText = String(text || "");

  if (safeText.length <= maxLength) {
    return safeText;
  }

  return safeText.slice(0, maxLength);
}

async function handleSaveConfirmedAiNote(payload) {
  const config = await getConfig();
  validateConfig(config);
  validateConfirmedPayload(payload);

  const summary = sanitizeNoteText(payload.summary);
  const originalText = sanitizeOriginalText(payload.text);
  const question = sanitizeOriginalText(payload.question || "");
  const title = limitTitle(sanitizeTitle(payload.title));
  const category = limitCategory(payload.category || "未分类");
  const tags = normalizeTags(payload.tags);

  await createNotionPage({
    config: config,
    payload: {
      source: payload.source,
      url: payload.url,
      question: question,
      text: originalText
    },
    title: title,
    category: category,
    tags: tags,
    summary: summary
  });

  return {
    summary: summary
  };
}

async function handleLegacySaveAiNote(payload) {
  const summaryResult = await handleSummarizeAiNote(payload);

  await handleSaveConfirmedAiNote({
    source: payload.source,
    url: payload.url,
    question: payload.question || "",
    text: payload.text,
    title: summaryResult.title,
    category: summaryResult.category,
    tags: summaryResult.tags,
    summary: summaryResult.summary
  });

  return {
    summary: summaryResult.summary
  };
}

async function getConfig() {
  const savedConfig = await chrome.storage.local.get(DEFAULT_CONFIG);

  return {
    notionToken: savedConfig.notionToken || "",
    notionDatabaseId: savedConfig.notionDatabaseId || "",
    aiProvider: savedConfig.aiProvider || savedConfig.provider || DEFAULT_CONFIG.aiProvider,
    aiApiKey: savedConfig.aiApiKey || savedConfig.llmApiKey || "",
    aiEndpoint: savedConfig.aiEndpoint || savedConfig.llmApiEndpoint || DEFAULT_CONFIG.aiEndpoint,
    aiModel: savedConfig.aiModel || savedConfig.llmModel || DEFAULT_CONFIG.aiModel,
    aiSystemPrompt: savedConfig.aiSystemPrompt || ""
  };
}

function validateConfig(config) {
  if (!config.notionToken) {
    throw new Error("缺少 Notion Token，请先在插件设置页填写 Notion API Token。");
  }

  if (!config.notionDatabaseId) {
    throw new Error("缺少 Notion Database ID，请先在插件设置页填写 Notion Database ID。");
  }

  if (!config.aiApiKey) {
    throw new Error("缺少大模型 API Key，请先在插件设置页填写大模型 API Key。");
  }

  if (!config.aiEndpoint) {
    throw new Error("缺少大模型 API Endpoint，请先在插件设置页填写接口地址。");
  }
}

function validatePayload(payload) {
  if (!payload || typeof payload.text !== "string" || !payload.text.trim()) {
    throw new Error("AI 回答内容为空，无法保存。");
  }
}

function validateConfirmedPayload(payload) {
  validatePayload(payload);

  if (!payload.title || !String(payload.title).trim()) {
    throw new Error("标题为空，请先填写标题。");
  }

  if (!payload.category || !String(payload.category).trim()) {
    throw new Error("分类为空，请先填写分类。");
  }

  if (!payload.summary || !String(payload.summary).trim()) {
    throw new Error("知识点内容为空，请先填写内容。");
  }
}

async function summarizeText(text, question, summaryMode, config) {
  let response;
  const questionText = question ? "用户问题：\n" + question + "\n\n" : "";
  const hasCustomSystemPrompt = Boolean(config.aiSystemPrompt && config.aiSystemPrompt.trim());
  const summaryInstruction = createSummaryInstruction(summaryMode, hasCustomSystemPrompt);

  try {
    response = await fetch(config.aiEndpoint || DEFAULT_CONFIG.aiEndpoint, {
      method: "POST",
      headers: {
        "Authorization": "Bearer " + config.aiApiKey,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model: config.aiModel || DEFAULT_CONFIG.aiModel,
        messages: [
          {
            role: "system",
            content: config.aiSystemPrompt || DEFAULT_SYSTEM_PROMPT
          },
          {
            role: "user",
            content: questionText + "AI 回答：\n" + text + "\n\n" + summaryInstruction
          }
        ],
        temperature: 0.3
      })
    });
  } catch (error) {
    throw new Error("大模型请求失败：" + error.message);
  }

  if (!response.ok) {
    const errorBody = await readResponseBody(response);
    throw new Error("大模型请求失败，状态码：" + response.status + "，响应：" + errorBody);
  }

  let data;
  try {
    data = await response.json();
  } catch (error) {
    throw new Error("大模型返回内容不是有效 JSON。");
  }

  const summary = data &&
    data.choices &&
    data.choices[0] &&
    data.choices[0].message &&
    data.choices[0].message.content;

  if (typeof summary !== "string" || !summary.trim()) {
    throw new Error("大模型返回格式异常，未找到 choices[0].message.content。");
  }

  return summary.trim();
}

function normalizeSummaryMode(summaryMode) {
  return summaryMode === "brief" ? "brief" : "complete";
}

function createSummaryInstruction(summaryMode, hasCustomSystemPrompt) {
  if (hasCustomSystemPrompt) {
    return summaryMode === "brief" ?
      "请严格按照 System Prompt 指定的风格和结构总结，并尽量简短，只保留最关键内容。" :
      "请严格按照 System Prompt 指定的风格和结构总结，保留必要细节、关键概念和重要例子。";
  }

  return summaryMode === "brief" ?
    "请结合用户问题，将 AI 回答提取为1到3个最关键知识点，适合作为快速复习，语言尽量简短。请用纯文本编号列表输出，不要使用 Markdown 粗体或标题标记。" :
    "请结合用户问题，将 AI 回答提取为3到5个核心知识点，适合作为笔记复习，保留必要细节和关键例子。请用纯文本编号列表输出，不要使用 Markdown 粗体或标题标记。";
}

async function createNotionPage(context) {
  const database = await ensureClassificationProperties(context.config);
  let response;

  try {
    response = await fetch("https://api.notion.com/v1/pages", {
      method: "POST",
      headers: {
        "Authorization": "Bearer " + context.config.notionToken,
        "Content-Type": "application/json",
        "Notion-Version": "2022-06-28"
      },
      body: JSON.stringify(buildNotionPageBody(context, database))
    });
  } catch (error) {
    throw new Error("Notion 请求失败：" + error.message);
  }

  if (!response.ok) {
    const errorBody = await readResponseBody(response);
    throw new Error("Notion 保存失败，状态码：" + response.status + "，响应：" + errorBody);
  }

  try {
    return await response.json();
  } catch (error) {
    throw new Error("Notion 返回内容不是有效 JSON。");
  }
}

async function ensureClassificationProperties(config) {
  const database = await fetchNotionDatabase(config);
  const properties = database.properties || {};
  const missingProperties = {};

  if (!properties[CATEGORY_PROPERTY_NAME]) {
    missingProperties[CATEGORY_PROPERTY_NAME] = {
      select: {}
    };
  }

  if (!properties[TAGS_PROPERTY_NAME]) {
    missingProperties[TAGS_PROPERTY_NAME] = {
      multi_select: {}
    };
  }

  if (Object.keys(missingProperties).length === 0) {
    return database;
  }

  return updateNotionDatabaseProperties(config, missingProperties);
}

async function fetchNotionDatabase(config) {
  const response = await fetch("https://api.notion.com/v1/databases/" + encodeURIComponent(config.notionDatabaseId), {
    method: "GET",
    headers: {
      "Authorization": "Bearer " + config.notionToken,
      "Notion-Version": "2022-06-28"
    }
  });

  if (!response.ok) {
    const errorBody = await readResponseBody(response);
    throw new Error("读取 Notion 数据库失败，状态码：" + response.status + "，响应：" + errorBody);
  }

  return response.json();
}

async function updateNotionDatabaseProperties(config, properties) {
  const response = await fetch("https://api.notion.com/v1/databases/" + encodeURIComponent(config.notionDatabaseId), {
    method: "PATCH",
    headers: {
      "Authorization": "Bearer " + config.notionToken,
      "Content-Type": "application/json",
      "Notion-Version": "2022-06-28"
    },
    body: JSON.stringify({
      properties: properties
    })
  });

  if (!response.ok) {
    const errorBody = await readResponseBody(response);
    throw new Error("创建 Notion 分类属性失败，状态码：" + response.status + "，响应：" + errorBody);
  }

  return response.json();
}

function buildNotionPageBody(context, database) {
  const savedAt = new Date().toISOString();
  const sourceName = normalizeSourceName(context.payload.source);
  const pageUrl = context.payload.url || "";
  const question = context.payload.question || "";
  const title = context.title || createContentTitle(context.summary, question || context.payload.text);
  const category = limitCategory(context.category || "未分类");
  const tags = normalizeTags(context.tags);
  const properties = buildPageProperties(title, category, tags, database);
  const children = [
    createHeadingBlock("用户问题"),
    createParagraphBlocks(question || "未检测到用户问题"),
    createHeadingBlock("知识点汇总"),
    createParagraphBlocks(context.summary),
    createHeadingBlock("分类"),
    createParagraphBlocks(category),
    createHeadingBlock("标签"),
    createParagraphBlocks(tags.length > 0 ? tags.join("，") : "未设置"),
    createHeadingBlock("原始文本"),
    createParagraphBlocks(context.payload.text),
    createHeadingBlock("来源 URL"),
    createParagraphBlocks(pageUrl),
    createHeadingBlock("来源平台"),
    createParagraphBlocks(sourceName),
    createHeadingBlock("保存时间"),
    createParagraphBlocks(formatLocalTime(savedAt))
  ].flat();

  return {
    parent: {
      database_id: context.config.notionDatabaseId
    },
    properties: properties,
    children: children
  };
}

function buildPageProperties(title, category, tags, database) {
  const databaseProperties = database.properties || {};
  const properties = {
    // Notion Database 必须有一个标题属性；这里默认标题属性名称为 Name。
    Name: {
      title: [
        {
          text: {
            content: title
          }
        }
      ]
    }
  };

  if (databaseProperties[CATEGORY_PROPERTY_NAME] &&
    databaseProperties[CATEGORY_PROPERTY_NAME].type === "select") {
    properties[CATEGORY_PROPERTY_NAME] = {
      select: {
        name: category
      }
    };
  }

  if (databaseProperties[TAGS_PROPERTY_NAME] &&
    databaseProperties[TAGS_PROPERTY_NAME].type === "multi_select") {
    properties[TAGS_PROPERTY_NAME] = {
      multi_select: tags.map(function (tag) {
        return {
          name: tag
        };
      })
    };
  }

  return properties;
}

function createContentTitle(summary, fallbackText) {
  const titleSource = getFirstUsefulLine(summary) || getFirstUsefulLine(fallbackText) || "AI 笔记";
  const cleanedTitle = sanitizeTitle(titleSource);

  return limitTitle(cleanedTitle || "AI 笔记");
}

function sanitizeTitle(title) {
  return sanitizeNoteText(title)
    .replace(/^\s*(\d+|[一二三四五六七八九十]+)[\.、)]\s*/g, "")
    .replace(/^(核心知识点|知识点|主题|标题|笔记)[:：]\s*/g, "")
    .replace(/^(关于|有关)\s*/g, "")
    .replace(/[。！？.!?；;：:，,、]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function getFirstUsefulLine(text) {
  const lines = String(text || "")
    .split(/\n+/)
    .map(function (line) {
      return sanitizeNoteText(line).trim();
    })
    .filter(function (line) {
      return line &&
        !/^好的/.test(line) &&
        !/^以下是/.test(line) &&
        !/^知识点汇总$/.test(line) &&
        !/^原始文本$/.test(line);
    });

  return lines[0] || "";
}

function limitTitle(title) {
  const maxLength = 15;

  if (title.length <= maxLength) {
    return title;
  }

  return title.slice(0, maxLength).replace(/[，,。；;：:\s]+$/g, "");
}

function createCategory(summary, textForCategory) {
  const text = sanitizeNoteText(summary + "\n" + textForCategory);
  const title = createContentTitle(summary, textForCategory);

  if (/算法|复杂度|数据结构|编程|代码|程序|函数|模型|机器学习|AI|人工智能/i.test(text)) {
    return "技术";
  }

  if (/医学|法律|金融|经济|历史|文学|哲学|心理|教育|大学|学院|研究/i.test(text)) {
    return "学习";
  }

  if (/项目|产品|需求|方案|计划|复盘|会议|任务/i.test(text)) {
    return "工作";
  }

  return limitCategory(title || "未分类");
}

function limitCategory(category) {
  const cleanedCategory = sanitizeNoteText(category)
    .replace(/[。！？.!?；;：:，,、]+$/g, "")
    .trim() || "未分类";

  return cleanedCategory.slice(0, 20);
}

function createTags(summary, textForTags, source, category) {
  const text = sanitizeNoteText(summary + "\n" + textForTags);
  const tags = [];

  if (category) {
    tags.push(category);
  }

  if (source) {
    tags.push(normalizeSourceName(source));
  }

  const keywordMatch = text.match(/[A-Za-z][A-Za-z0-9'’.-]{1,30}|[\u4e00-\u9fa5]{2,8}/g) || [];

  keywordMatch.forEach(function (keyword) {
    const tag = keyword.replace(/^[\d.、)\s]+/, "").trim();

    if (tag &&
      tag.length <= 12 &&
      !tags.includes(tag) &&
      !/^(好的|以下|内容|核心|知识点|总结|笔记|适合)$/.test(tag)) {
      tags.push(tag);
    }
  });

  return tags.slice(0, 5);
}

function normalizeTags(tags) {
  if (!Array.isArray(tags)) {
    return [];
  }

  return tags
    .map(function (tag) {
      return String(tag || "").trim();
    })
    .filter(Boolean)
    .filter(function (tag, index, allTags) {
      return allTags.indexOf(tag) === index;
    })
    .slice(0, 8);
}

function sanitizeNoteText(text) {
  return normalizeExtractedText(text)
    .replace(/\*\*(.*?)\*\*/g, "$1")
    .replace(/__(.*?)__/g, "$1")
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")
    .replace(/```+/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function sanitizeOriginalText(text) {
  return normalizeExtractedText(text)
    .replace(/💾 保存笔记/g, "")
    .replace(/总结中\.\.\.|保存中\.\.\.|✅ 已保存|❌ 保存失败|❌ 总结失败|未检测到内容/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function normalizeExtractedText(text) {
  return String(text || "")
    // 部分网页会把下标/上标抽取成换行，例如 h\n2，这里合并为 h2。
    .replace(/([A-Za-z])\s*\n\s*([0-9]+)/g, "$1$2")
    // 修复 O\n(log n)、h\n(n) 这类复杂度或函数写法。
    .replace(/([A-Za-z])\s*\n\s*(\()/g, "$1$2")
    // 修复英文缩写被抽成逐行字符的情况。
    .replace(/([A-Za-z])\s*\n\s*([A-Za-z])(?=\s|\)|,|，|。|$)/g, "$1$2");
}

function createHeadingBlock(text) {
  return {
    object: "block",
    type: "heading_2",
    heading_2: {
      rich_text: [
        {
          type: "text",
          text: {
            content: limitRichText(text)
          }
        }
      ]
    }
  };
}

function createParagraphBlocks(text) {
  const chunks = splitText(String(text || "").trim(), 1900);

  if (chunks.length === 0) {
    return [createParagraphBlock("")];
  }

  return chunks.map(function (chunk) {
    return createParagraphBlock(chunk);
  });
}

function createParagraphBlock(text) {
  const richText = text ? [
    {
      type: "text",
      text: {
        content: limitRichText(text)
      }
    }
  ] : [];

  return {
    object: "block",
    type: "paragraph",
    paragraph: {
      rich_text: richText
    }
  };
}

function splitText(text, chunkSize) {
  const chunks = [];

  for (let index = 0; index < text.length; index += chunkSize) {
    chunks.push(text.slice(index, index + chunkSize));
  }

  return chunks;
}

function limitRichText(text) {
  return String(text || "").slice(0, 1900);
}

async function readResponseBody(response) {
  try {
    const text = await response.text();
    return text || "空响应";
  } catch (error) {
    return "无法读取响应内容：" + error.message;
  }
}

function normalizeSourceName(source) {
  if (source === "gemini") {
    return "Gemini";
  }

  if (source === "chatgpt") {
    return "ChatGPT";
  }

  return source || "未知平台";
}

function formatLocalTime(isoString) {
  return new Date(isoString).toLocaleString("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit"
  });
}
