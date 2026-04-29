
***

# 💾 AI 回答保存到 Notion

这是一个纯 JavaScript、Manifest V3 的 Chrome 插件。它可以在 ChatGPT 和 Gemini 网页端的 AI 回答旁注入 **“💾 保存笔记”** 按钮，支持选择一段或多段对话，调用大模型生成知识点总结，并保存到 Notion 数据库。

## ✨ 主要功能

* **多平台支持**：支持 ChatGPT (`chatgpt.com`, `chat.openai.com`) 和 Gemini (`gemini.google.com`)。
* **智能识别**：自动识别用户问题和 AI 回答，可选择保存一段或多段对话。
* **多级总结**：可选择总结程度（**完整**保留细节，或**简短**提炼要点）。
* **高度自定义**：支持自定义 System Prompt，例如“请以康奈尔笔记法总结这段对话”。
* **保存前编辑**：支持手动修改标题、分类、标签、用户问题和知识点内容。
* **Notion 深度集成**：自动保存到 Notion，并自动写入分类属性 `Category` 和标签属性 `Tags`。
* **AI 标签预测**：自动预测 1-3 个标签，保存前仍可手动修改。

---

## 🛠️ 在 Chrome 中加载插件

1.  打开 Chrome 浏览器。
2.  在地址栏输入 `chrome://extensions/` 并回车。
3.  打开右上角的 **“开发者模式”** 开关。
4.  点击左上角的 **“加载已解压的扩展程序”**。
5.  选择本项目所在的文件夹。
6.  加载完成后，点击插件详情页中的 **“扩展程序选项”** 进行配置。

> **提示**：修改代码后，需要回到 `chrome://extensions/`，点击该插件的“重新加载”图标，然后刷新 ChatGPT 或 Gemini 页面即可生效。

---

## ⚙️ 配置指南

### 1. 配置 Notion

**获取 Notion API Token**
1.  打开 [Notion Integrations](https://www.notion.so/my-integrations)。
2.  点击创建新的 integration。
3.  复制生成的 `Internal Integration Secret`。
4.  打开插件配置页，将其填写到 **Notion API Token** 框内。

**获取 Notion Database ID**
1.  打开用于保存笔记的 Notion Database。
2.  复制浏览器地址栏链接。链接中通常有一段 **32 位左右的字符串**，这就是 Database ID（如果链接后面有 `?v=...` 等参数，只复制数据库 ID 部分）。

**共享 Database 给 Integration（关键！）**
Notion Database 必须授权给你的 integration：
1.  打开 Notion Database 页面。
2.  点击右上角的 `...` 或 `Share`。
3.  搜索并找到你的 integration。
4.  授权其访问该 Database。

**Notion Database 属性要求**
* **必填属性**：数据库必须包含一个名为 `Name` 的标题（Title）属性。插件会把笔记标题写入这个属性。
* **自动创建属性**：插件会自动尝试创建以下属性：
    * `Category`：**Select** 类型，用于分类和分组。
    * `Tags`：**Multi-select** 类型，用于标签筛选。
* *如果自动创建失败，可以在 Notion 中手动添加这两个属性。建议在 Notion 中按 `Category` 分组，这样就能把笔记分成“技术”、“学习”、“工作”等类别。*

### 2. 配置 DeepSeek

1.  打开 [DeepSeek 开放平台](https://platform.deepseek.com/)。
2.  创建并复制 API Key。
3.  打开插件配置页，填写以下信息：
    * **Provider**：默认 `deepseek`
    * **API Key**：你的 DeepSeek API Key
    * **API Endpoint**：默认 `https://api.deepseek.com/chat/completions`
    * **Model**：默认 `deepseek-chat`
4.  点击“保存配置”。

---

## 📝 自定义 Prompt

插件配置页提供 `System Prompt` 输入框。
* 如果留空，插件会使用默认的知识点总结方式。
* 如果填写自定义 Prompt，插件会按照你的指令组织总结内容。

**Prompt 示例：**
> 请以康奈尔笔记法总结这段对话，输出线索、笔记和总结三部分。
> 请用考试复习卡片的形式总结，包含概念、易错点和例题。

*(注：选择“总结完整”时会保留更多细节；选择“简短”时会压缩为更适合快速复习的版本。)*

---

## 🚀 使用方法

1.  打开 ChatGPT 或 Gemini 页面。
2.  等待 AI 生成回答完毕。
3.  点击回答旁边的 **“💾 保存笔记”** 按钮。
4.  在弹窗中选择要保存的对话片段。
5.  选择总结程度（**总结完整** 或 **简短**），点击 **“生成总结”**。
6.  在确认窗口中核对并编辑标题、分类、标签、用户问题和知识点内容。
    * *标签会由 DeepSeek 根据对话内容自动预测 1-3 个，插件也会保留本地关键词提取作为备用。你可以在此处继续增删。*
7.  点击 **“确认保存到 Notion”**。
8.  保存成功后，按钮会显示 **“✅ 已保存”**。

---

## 📚 多段对话保存说明

当你勾选多段对话时，插件会把选中的对话整理为类似以下格式：

```text
用户问题 1：
...
AI 回答 1：
...
---
用户问题 2：
...
AI 回答 2：
...
```

大模型会基于这些完整上下文生成一份统一的总结。此功能非常适合保存一次连续讨论、一个主题下的多轮问答，或一组连贯的学习笔记。

---

## ❓ 常见问题 (FAQ)

| 问题现象 | 排查指南 |
| :--- | :--- |
| **没有出现“💾 保存笔记”按钮** | 1. 确认插件已经启用。<br>2. 刷新 ChatGPT 或 Gemini 页面。<br>3. 确认网址是 `chatgpt.com`, `chat.openai.com` 或 `gemini.google.com`。<br>4. 如果网页结构更新，可能需要更新插件的 DOM 选择器代码。 |
| **保存失败** | 1. 检查插件配置是否保存完整。<br>2. 检查 Notion / DeepSeek 的 Token/Key/ID 是否正确。<br>3. 确认网络环境可以正常访问 Notion 和 DeepSeek API。 |
| **Notion API 报错** | 1. 确认 Database **已共享** 给 integration。<br>2. 确认 Database 中存在 `Name` 标题属性。<br>3. 如果 `Category` (Select) 或 `Tags` (Multi-select) 创建失败，请手动添加。<br>4. 确认 Database ID 没有多余的 URL 字符。 |
| **大模型 API 报错** | 1. 确认 DeepSeek API Key 有效且账号有余额/额度。<br>2. 确认 API Endpoint 为 `https://api.deepseek.com/chat/completions`。<br>3. 确认 Model 填写正确。 |
| **内容出现奇怪换行** | 部分网页会把下标、公式或复杂度符号拆成多行。插件已做基础修复（如把 `h` 和下一行的 `2` 合并为 `h2`）。如果仍有少量异常，可在确认保存前手动调整。 |

---

## 🔒 隐私说明

本插件遵循严格的本地化与直连原则：只会在你点击“💾 保存笔记”并确认保存时处理当前选中的对话内容。总结请求直接发送到你配置的大模型 API，保存请求直接发送到你的 Notion API，**不经过任何第三方服务器**。