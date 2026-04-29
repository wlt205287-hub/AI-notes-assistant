(function () {
  "use strict";

  const BUTTON_TEXT = "💾 保存笔记";
  const INJECTED_ATTRIBUTE = "data-ai-note-button-injected";
  const BUTTON_CLASS = "ai-note-save-button";
  const WRAPPER_CLASS = "ai-note-save-button-wrapper";
  const MODAL_ID = "ai-note-editor-modal";
  const MIN_TEXT_LENGTH = 2;
  const SCAN_DELAY = 300;

  const SITE_CONFIGS = [
    {
      source: "chatgpt",
      hosts: ["chatgpt.com", "chat.openai.com"],
      answerSelectors: [
        "[data-message-author-role=\"assistant\"]",
        "article [data-message-author-role=\"assistant\"]",
        "article:has([data-message-author-role=\"assistant\"])",
        "[data-testid*=\"conversation-turn\"] [data-message-author-role=\"assistant\"]",
        ".markdown.prose"
      ],
      userSelectors: [
        "[data-message-author-role=\"user\"]",
        "article:has([data-message-author-role=\"user\"])",
        "[data-testid*=\"conversation-turn\"] [data-message-author-role=\"user\"]"
      ],
      textSelectors: [
        ".markdown",
        "[data-message-author-role=\"assistant\"]",
        "[data-message-author-role=\"user\"]"
      ]
    },
    {
      source: "gemini",
      hosts: ["gemini.google.com"],
      answerSelectors: [
        "message-content",
        ".model-response-text",
        ".response-container",
        ".response-content",
        "[data-response-index]",
        "div[class*=\"model-response\"]",
        "div[class*=\"response\"] message-content"
      ],
      userSelectors: [
        "user-query",
        ".user-query",
        ".query-text",
        ".user-query-container",
        "[data-test-id=\"user-query\"]",
        "div[class*=\"user-query\"]"
      ],
      textSelectors: [
        "message-content",
        ".model-response-text",
        ".response-content",
        ".markdown",
        ".query-text"
      ]
    }
  ];

  let scanTimer = null;

  function getCurrentSiteConfig() {
    return SITE_CONFIGS.find(function (config) {
      return config.hosts.includes(window.location.hostname);
    }) || null;
  }

  function queryAllSafely(selector, root) {
    try {
      return Array.from((root || document).querySelectorAll(selector));
    } catch (error) {
      return [];
    }
  }

  function uniqueElements(elements) {
    return Array.from(new Set(elements)).filter(function (element) {
      return element instanceof HTMLElement;
    });
  }

  function isVisible(element) {
    const rect = element.getBoundingClientRect();
    const style = window.getComputedStyle(element);

    return rect.width > 0 &&
      rect.height > 0 &&
      style.display !== "none" &&
      style.visibility !== "hidden";
  }

  function isInsideInjectedUi(element) {
    return Boolean(element.closest("." + WRAPPER_CLASS)) ||
      Boolean(element.closest("#" + MODAL_ID));
  }

  function hasInjectedButton(element) {
    return element.getAttribute(INJECTED_ATTRIBUTE) === "true" ||
      Boolean(element.querySelector("." + BUTTON_CLASS));
  }

  function getAnswerElements(config) {
    const candidates = config.answerSelectors.flatMap(function (selector) {
      return queryAllSafely(selector, document);
    });

    return removeNestedElements(uniqueElements(candidates)).filter(function (element) {
      return isVisible(element) && !isInsideInjectedUi(element);
    });
  }

  function removeNestedElements(elements) {
    return elements.filter(function (element) {
      return !elements.some(function (otherElement) {
        return otherElement !== element && otherElement.contains(element);
      });
    });
  }

  function sortByDocumentPosition(elements) {
    return elements.slice().sort(function (a, b) {
      if (a === b) {
        return 0;
      }

      return a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
    });
  }

  function findBestTextElement(element, config) {
    for (const selector of config.textSelectors) {
      const candidates = queryAllSafely(selector, element)
        .filter(function (target) {
          return target &&
            target instanceof HTMLElement &&
            isVisible(target) &&
            !isInsideInjectedUi(target);
        });

      if (candidates.length > 0) {
        return candidates.reduce(function (best, current) {
          return getCleanText(current).length > getCleanText(best).length ? current : best;
        }, candidates[0]);
      }
    }

    return element;
  }

  function getCleanText(element) {
    return normalizeExtractedText(element.innerText || element.textContent || "")
      .replace(BUTTON_TEXT, "")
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

  function getReadableText(element, config) {
    // 只读取一个最佳文本节点，避免父子节点文本重复叠加。
    return getCleanText(findBestTextElement(element, config));
  }

  function getUserElements(config) {
    const candidates = config.userSelectors.flatMap(function (selector) {
      return queryAllSafely(selector, document);
    });

    return removeNestedElements(uniqueElements(candidates)).filter(function (element) {
      return isVisible(element) && !isInsideInjectedUi(element);
    });
  }

  function getConversationPairs(config) {
    const messages = [];

    getUserElements(config).forEach(function (element) {
      const text = getReadableText(element, config);

      if (text.length >= MIN_TEXT_LENGTH) {
        messages.push({
          type: "user",
          element: element,
          text: text
        });
      }
    });

    getAnswerElements(config).forEach(function (element) {
      const text = getReadableText(element, config);

      if (text.length >= MIN_TEXT_LENGTH) {
        messages.push({
          type: "assistant",
          element: element,
          text: text
        });
      }
    });

    const sortedMessages = sortByDocumentPosition(messages.map(function (message) {
      return message.element;
    })).map(function (element) {
      return messages.find(function (message) {
        return message.element === element;
      });
    });

    const pairs = [];
    let latestUserText = "";

    sortedMessages.forEach(function (message) {
      if (message.type === "user") {
        latestUserText = message.text;
        return;
      }

      if (message.type === "assistant") {
        pairs.push({
          question: latestUserText,
          answer: message.text,
          answerElement: message.element
        });
      }
    });

    return pairs;
  }

  function findCurrentPairIndex(pairs, answerElement) {
    return Math.max(0, pairs.findIndex(function (pair) {
      return pair.answerElement === answerElement || pair.answerElement.contains(answerElement) || answerElement.contains(pair.answerElement);
    }));
  }

  function createButtonWrapper() {
    const wrapper = document.createElement("div");
    wrapper.className = WRAPPER_CLASS;
    wrapper.style.display = "flex";
    wrapper.style.justifyContent = "flex-end";
    wrapper.style.alignItems = "center";
    wrapper.style.marginTop = "8px";
    wrapper.style.marginBottom = "2px";
    wrapper.style.pointerEvents = "auto";
    return wrapper;
  }

  function createSaveButton(answerElement, config) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = BUTTON_CLASS;
    button.textContent = BUTTON_TEXT;
    button.setAttribute("aria-label", "保存这条 AI 回答到 Notion");
    applyButtonStyle(button);

    button.addEventListener("mouseenter", function () {
      if (!button.disabled) {
        button.style.background = "#1257b7";
      }
    });

    button.addEventListener("mouseleave", function () {
      if (!button.disabled && button.dataset.state !== "saved" && button.dataset.state !== "error") {
        button.style.background = "#1769e0";
      }
    });

    button.addEventListener("click", function () {
      handleSaveClick(button, answerElement, config);
    });

    return button;
  }

  function applyButtonStyle(button) {
    button.style.display = "inline-flex";
    button.style.alignItems = "center";
    button.style.justifyContent = "center";
    button.style.minHeight = "30px";
    button.style.padding = "5px 10px";
    button.style.border = "1px solid rgba(60, 64, 67, 0.18)";
    button.style.borderRadius = "8px";
    button.style.fontSize = "13px";
    button.style.fontWeight = "600";
    button.style.lineHeight = "1.4";
    button.style.color = "#ffffff";
    button.style.background = "#1769e0";
    button.style.boxShadow = "0 2px 8px rgba(60, 64, 67, 0.14)";
    button.style.cursor = "pointer";
    button.style.transition = "background 120ms ease, opacity 120ms ease";
  }

  function injectButton(answerElement, config) {
    if (hasInjectedButton(answerElement)) {
      return;
    }

    const text = getReadableText(answerElement, config);
    if (text.length < MIN_TEXT_LENGTH) {
      return;
    }

    const wrapper = createButtonWrapper();
    const button = createSaveButton(answerElement, config);

    wrapper.append(button);
    answerElement.append(wrapper);
    answerElement.setAttribute(INJECTED_ATTRIBUTE, "true");
  }

  function setButtonState(button, text, state) {
    button.textContent = text;
    button.dataset.state = state;

    if (state === "saving") {
      button.style.background = "#5f6368";
      button.style.opacity = "0.82";
      return;
    }

    if (state === "saved") {
      button.style.background = "#137333";
      button.style.opacity = "1";
      return;
    }

    if (state === "error" || state === "empty") {
      button.style.background = "#b3261e";
      button.style.opacity = "1";
      return;
    }

    button.style.background = "#1769e0";
    button.style.opacity = "1";
  }

  function handleSaveClick(button, answerElement, config) {
    const pairs = getConversationPairs(config);
    const currentPairIndex = findCurrentPairIndex(pairs, answerElement);

    if (pairs.length === 0) {
      setButtonState(button, "未检测到内容", "empty");
      window.setTimeout(function () {
        setButtonState(button, BUTTON_TEXT, "idle");
      }, 1800);
      return;
    }

    showConversationPickerModal({
      button: button,
      source: config.source,
      url: window.location.href,
      pairs: pairs,
      currentPairIndex: currentPairIndex
    });
  }

  function showConversationPickerModal(context) {
    closeEditorModal();

    const overlay = createModalOverlay();
    const panel = createModalPanel("选择要保存的对话片段");
    const modeField = createSummaryModeField();
    const list = document.createElement("div");
    const status = createStatusElement();
    const actions = createActionRow();
    const cancelButton = createSecondaryButton("取消");
    const confirmButton = createPrimaryButton("生成总结");

    list.style.display = "grid";
    list.style.gap = "10px";
    list.style.maxHeight = "56vh";
    list.style.overflow = "auto";

    context.pairs.forEach(function (pair, index) {
      list.append(createPairCheckbox(pair, index, index === context.currentPairIndex));
    });

    const tip = document.createElement("p");
    tip.textContent = "可勾选一段或多段对话，插件会把选中的内容合并生成一条笔记。";
    tip.style.margin = "0 0 12px";
    tip.style.color = "#5f6368";
    tip.style.fontSize = "13px";
    tip.style.lineHeight = "1.5";

    actions.append(cancelButton, confirmButton);
    panel.append(tip, modeField, list, status, actions);
    overlay.append(panel);
    document.documentElement.append(overlay);

    overlay.addEventListener("click", function (event) {
      if (event.target === overlay) {
        closeEditorModal();
      }
    });

    cancelButton.addEventListener("click", closeEditorModal);
    confirmButton.addEventListener("click", function () {
      const selectedPairs = Array.from(panel.querySelectorAll("input[type='checkbox']:checked"))
        .map(function (input) {
          return context.pairs[Number(input.value)];
        })
        .filter(Boolean);

      summarizeSelectedPairs({
        button: context.button,
        source: context.source,
        url: context.url,
        pairs: selectedPairs,
        summaryMode: getSummaryModeValue(),
        confirmButton: confirmButton,
        status: status
      });
    });
  }

  function createSummaryModeField() {
    const label = document.createElement("label");
    const select = document.createElement("select");

    label.textContent = "总结程度";
    label.style.display = "block";
    label.style.margin = "0 0 12px";
    label.style.fontSize = "13px";
    label.style.color = "#5f6368";

    select.id = "ai-note-summary-mode";
    select.style.width = "100%";
    select.style.marginTop = "6px";
    select.style.padding = "8px 10px";
    select.style.border = "1px solid #dadce0";
    select.style.borderRadius = "8px";
    select.style.font = "inherit";
    select.style.color = "#202124";
    select.style.background = "#fff";
    select.style.boxSizing = "border-box";

    select.append(
      createOption("complete", "总结完整"),
      createOption("brief", "简短")
    );

    label.append(select);
    return label;
  }

  function createOption(value, text) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = text;
    return option;
  }

  function getSummaryModeValue() {
    const select = document.getElementById("ai-note-summary-mode");
    return select ? select.value : "complete";
  }

  function createPairCheckbox(pair, index, checked) {
    const label = document.createElement("label");
    const checkbox = document.createElement("input");
    const body = document.createElement("div");
    const title = document.createElement("div");
    const preview = document.createElement("div");

    label.style.display = "grid";
    label.style.gridTemplateColumns = "20px 1fr";
    label.style.gap = "10px";
    label.style.padding = "10px";
    label.style.border = "1px solid #dadce0";
    label.style.borderRadius = "8px";
    label.style.cursor = "pointer";
    label.style.background = "#fff";

    checkbox.type = "checkbox";
    checkbox.value = String(index);
    checkbox.checked = checked;
    checkbox.style.marginTop = "3px";

    title.textContent = "对话 " + (index + 1);
    title.style.fontWeight = "700";
    title.style.color = "#202124";
    title.style.marginBottom = "4px";

    preview.textContent = "问：" + compactText(pair.question || "未检测到用户问题", 70) + "\n答：" + compactText(pair.answer, 110);
    preview.style.whiteSpace = "pre-line";
    preview.style.color = "#5f6368";
    preview.style.fontSize = "13px";
    preview.style.lineHeight = "1.5";

    body.append(title, preview);
    label.append(checkbox, body);
    return label;
  }

  async function summarizeSelectedPairs(context) {
    if (context.pairs.length === 0) {
      context.status.textContent = "请至少选择一段对话。";
      return;
    }

    context.confirmButton.disabled = true;
    context.confirmButton.textContent = "总结中...";
    context.status.textContent = "";
    setButtonState(context.button, "总结中...", "saving");

    const payload = buildPayloadFromPairs(context);

    try {
      const response = await chrome.runtime.sendMessage({
        type: "SUMMARIZE_AI_NOTE",
        payload: payload
      });

      if (!response || response.success !== true) {
        throw new Error(response && response.error ? response.error : "总结失败");
      }

      setButtonState(context.button, BUTTON_TEXT, "idle");
      showEditorModal({
        button: context.button,
        source: context.source,
        url: context.url,
        question: payload.question,
        originalText: payload.text,
        title: response.title || "AI 笔记",
        category: response.category || "未分类",
        tags: response.tags || [],
        summary: response.summary || ""
      });
    } catch (error) {
      console.error("生成 AI 笔记摘要失败：", error);
      context.status.textContent = error.message || "总结失败，请稍后重试。";
      context.confirmButton.disabled = false;
      context.confirmButton.textContent = "生成总结";
      setButtonState(context.button, "❌ 总结失败", "error");
    }
  }

  function buildPayloadFromPairs(context) {
    const question = context.pairs.map(function (pair, index) {
      return "用户问题 " + (index + 1) + "：\n" + (pair.question || "未检测到用户问题");
    }).join("\n\n");

    const text = context.pairs.map(function (pair, index) {
      return [
        "用户问题 " + (index + 1) + "：",
        pair.question || "未检测到用户问题",
        "",
        "AI 回答 " + (index + 1) + "：",
        pair.answer
      ].join("\n");
    }).join("\n\n---\n\n");

    return {
      source: context.source,
      url: context.url,
      summaryMode: context.summaryMode || "complete",
      question: question,
      text: text
    };
  }

  function showEditorModal(note) {
    closeEditorModal();

    const overlay = createModalOverlay();
    const panel = createModalPanel("保存到 Notion 前确认");

    panel.append(
      createField("标题（15字以内）", "ai-note-title", "input"),
      createField("分类（用于 Notion 分组）", "ai-note-category", "input"),
      createField("标签（用逗号分隔）", "ai-note-tags", "input"),
      createField("用户问题", "ai-note-question", "textarea-small"),
      createField("知识点内容", "ai-note-content", "textarea")
    );

    const status = createStatusElement();
    const actions = createActionRow();
    const cancelButton = createSecondaryButton("取消");
    const confirmButton = createPrimaryButton("确认保存到 Notion");
    actions.append(cancelButton, confirmButton);
    panel.append(status, actions);
    overlay.append(panel);
    document.documentElement.append(overlay);

    const titleInput = document.getElementById("ai-note-title");
    const categoryInput = document.getElementById("ai-note-category");
    const tagsInput = document.getElementById("ai-note-tags");
    const questionInput = document.getElementById("ai-note-question");
    const contentInput = document.getElementById("ai-note-content");

    titleInput.maxLength = 15;
    categoryInput.maxLength = 20;
    titleInput.value = note.title;
    categoryInput.value = note.category;
    tagsInput.value = note.tags.join(", ");
    questionInput.value = note.question || "";
    contentInput.value = note.summary;

    overlay.addEventListener("click", function (event) {
      if (event.target === overlay) {
        closeEditorModal();
      }
    });

    cancelButton.addEventListener("click", closeEditorModal);
    confirmButton.addEventListener("click", function () {
      confirmSaveNote({
        button: note.button,
        confirmButton: confirmButton,
        status: status,
        source: note.source,
        url: note.url,
        originalText: note.originalText,
        question: questionInput.value.trim(),
        title: titleInput.value.trim(),
        category: categoryInput.value.trim(),
        tags: splitTags(tagsInput.value),
        summary: contentInput.value.trim()
      });
    });

    titleInput.focus();
  }

  function createModalOverlay() {
    const overlay = document.createElement("div");
    overlay.id = MODAL_ID;
    overlay.style.position = "fixed";
    overlay.style.inset = "0";
    overlay.style.zIndex = "2147483647";
    overlay.style.display = "flex";
    overlay.style.alignItems = "center";
    overlay.style.justifyContent = "center";
    overlay.style.padding = "18px";
    overlay.style.background = "rgba(0, 0, 0, 0.45)";
    return overlay;
  }

  function createModalPanel(titleText) {
    const panel = document.createElement("div");
    const title = document.createElement("h2");

    panel.style.width = "min(760px, 100%)";
    panel.style.maxHeight = "88vh";
    panel.style.overflow = "auto";
    panel.style.padding = "18px";
    panel.style.borderRadius = "10px";
    panel.style.background = "#ffffff";
    panel.style.boxShadow = "0 20px 60px rgba(0, 0, 0, 0.28)";
    panel.style.color = "#202124";
    panel.style.fontFamily = "Arial, Microsoft YaHei, sans-serif";

    title.textContent = titleText;
    title.style.margin = "0 0 14px";
    title.style.fontSize = "18px";
    title.style.lineHeight = "1.4";
    panel.append(title);

    return panel;
  }

  function createField(labelText, id, type) {
    const label = document.createElement("label");
    const control = type === "textarea" || type === "textarea-small" ?
      document.createElement("textarea") :
      document.createElement("input");

    label.textContent = labelText;
    label.style.display = "block";
    label.style.marginTop = "12px";
    label.style.fontSize = "13px";
    label.style.color = "#5f6368";

    control.id = id;
    if (control.tagName === "TEXTAREA") {
      control.rows = type === "textarea-small" ? 3 : 9;
      control.style.resize = "vertical";
    } else {
      control.type = "text";
    }

    control.style.width = "100%";
    control.style.marginTop = "6px";
    control.style.padding = "8px 10px";
    control.style.border = "1px solid #dadce0";
    control.style.borderRadius = "8px";
    control.style.font = "inherit";
    control.style.color = "#202124";
    control.style.background = "#fff";
    control.style.boxSizing = "border-box";

    label.append(control);
    return label;
  }

  function createStatusElement() {
    const status = document.createElement("div");
    status.id = "ai-note-modal-status";
    status.style.minHeight = "20px";
    status.style.marginTop = "10px";
    status.style.color = "#b3261e";
    status.style.fontSize = "13px";
    return status;
  }

  function createActionRow() {
    const actions = document.createElement("div");
    actions.style.display = "flex";
    actions.style.justifyContent = "flex-end";
    actions.style.gap = "10px";
    actions.style.marginTop = "14px";
    return actions;
  }

  function createPrimaryButton(text) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = text;
    button.style.minHeight = "34px";
    button.style.padding = "6px 12px";
    button.style.border = "0";
    button.style.borderRadius = "8px";
    button.style.background = "#1769e0";
    button.style.color = "#fff";
    button.style.fontWeight = "600";
    button.style.cursor = "pointer";
    return button;
  }

  function createSecondaryButton(text) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = text;
    button.style.minHeight = "34px";
    button.style.padding = "6px 12px";
    button.style.border = "1px solid #dadce0";
    button.style.borderRadius = "8px";
    button.style.background = "#fff";
    button.style.color = "#202124";
    button.style.cursor = "pointer";
    return button;
  }

  function splitTags(value) {
    return value
      .split(/[,，]/)
      .map(function (tag) {
        return tag.trim();
      })
      .filter(Boolean)
      .slice(0, 8);
  }

  async function confirmSaveNote(note) {
    if (!note.title) {
      note.status.textContent = "请填写标题。";
      return;
    }

    if (!note.category) {
      note.status.textContent = "请填写分类。";
      return;
    }

    if (!note.summary) {
      note.status.textContent = "请填写知识点内容。";
      return;
    }

    note.confirmButton.disabled = true;
    note.confirmButton.textContent = "保存中...";
    note.status.textContent = "";

    try {
      const response = await chrome.runtime.sendMessage({
        type: "SAVE_CONFIRMED_AI_NOTE",
        payload: {
          source: note.source,
          url: note.url,
          question: note.question,
          text: note.originalText,
          title: note.title,
          category: note.category,
          tags: note.tags,
          summary: note.summary
        }
      });

      if (!response || response.success !== true) {
        throw new Error(response && response.error ? response.error : "保存失败");
      }

      setButtonState(note.button, "✅ 已保存", "saved");
      closeEditorModal();
    } catch (error) {
      console.error("保存 AI 笔记失败：", error);
      note.status.textContent = error.message || "保存失败，请稍后重试。";
      note.confirmButton.disabled = false;
      note.confirmButton.textContent = "确认保存到 Notion";
    }
  }

  function compactText(text, maxLength) {
    const cleanText = String(text || "").replace(/\s+/g, " ").trim();

    if (cleanText.length <= maxLength) {
      return cleanText;
    }

    return cleanText.slice(0, maxLength).trim() + "...";
  }

  function closeEditorModal() {
    const modal = document.getElementById(MODAL_ID);

    if (modal) {
      modal.remove();
    }
  }

  function scanAndInject() {
    const config = getCurrentSiteConfig();

    if (!config) {
      return;
    }

    getAnswerElements(config).forEach(function (answerElement) {
      injectButton(answerElement, config);
    });
  }

  function scheduleScan() {
    window.clearTimeout(scanTimer);
    scanTimer = window.setTimeout(scanAndInject, SCAN_DELAY);
  }

  function startObserver() {
    const observer = new MutationObserver(function () {
      scheduleScan();
    });

    observer.observe(document.documentElement, {
      childList: true,
      subtree: true
    });

    scanAndInject();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", startObserver);
  } else {
    startObserver();
  }
}());
