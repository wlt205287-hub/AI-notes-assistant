(function () {
  "use strict";

  const DEFAULT_OPTIONS = {
    notionToken: "",
    notionDatabaseId: "",
    aiProvider: "deepseek",
    aiApiKey: "",
    aiEndpoint: "https://api.deepseek.com/chat/completions",
    aiModel: "deepseek-chat",
    aiSystemPrompt: ""
  };

  const form = document.getElementById("options-form");
  const saveButton = document.getElementById("save-options-button");
  const statusElement = document.getElementById("options-status");

  let statusTimer = null;

  function setStatus(message, type) {
    window.clearTimeout(statusTimer);

    statusElement.textContent = message;
    statusElement.dataset.type = type || "success";

    if (!message) {
      return;
    }

    statusTimer = window.setTimeout(function () {
      statusElement.textContent = "";
      statusElement.dataset.type = "";
    }, 3000);
  }

  function setSaving(isSaving) {
    saveButton.disabled = isSaving;
    saveButton.textContent = isSaving ? "保存中..." : "保存配置";
  }

  function normalizeSavedOptions(savedOptions) {
    return {
      notionToken: savedOptions.notionToken || "",
      notionDatabaseId: savedOptions.notionDatabaseId || "",
      aiProvider: savedOptions.aiProvider || savedOptions.provider || DEFAULT_OPTIONS.aiProvider,
      aiApiKey: savedOptions.aiApiKey || savedOptions.llmApiKey || "",
      aiEndpoint: savedOptions.aiEndpoint || savedOptions.llmApiEndpoint || DEFAULT_OPTIONS.aiEndpoint,
      aiModel: savedOptions.aiModel || savedOptions.llmModel || DEFAULT_OPTIONS.aiModel,
      aiSystemPrompt: savedOptions.aiSystemPrompt || ""
    };
  }

  function fillForm(options) {
    form.elements.notionToken.value = options.notionToken;
    form.elements.notionDatabaseId.value = options.notionDatabaseId;
    form.elements.aiProvider.value = options.aiProvider;
    form.elements.aiApiKey.value = options.aiApiKey;
    form.elements.aiEndpoint.value = options.aiEndpoint;
    form.elements.aiModel.value = options.aiModel;
    form.elements.aiSystemPrompt.value = options.aiSystemPrompt;
  }

  function readForm() {
    return {
      notionToken: form.elements.notionToken.value.trim(),
      notionDatabaseId: form.elements.notionDatabaseId.value.trim(),
      aiProvider: form.elements.aiProvider.value.trim() || DEFAULT_OPTIONS.aiProvider,
      aiApiKey: form.elements.aiApiKey.value.trim(),
      aiEndpoint: form.elements.aiEndpoint.value.trim() || DEFAULT_OPTIONS.aiEndpoint,
      aiModel: form.elements.aiModel.value.trim() || DEFAULT_OPTIONS.aiModel,
      aiSystemPrompt: form.elements.aiSystemPrompt.value.trim()
    };
  }

  function validateOptions(options) {
    try {
      const url = new URL(options.aiEndpoint);

      if (url.protocol !== "https:") {
        throw new Error("大模型 API Endpoint 必须使用 https:// 地址。");
      }
    } catch (error) {
      throw new Error(error.message || "大模型 API Endpoint 不是有效地址。");
    }
  }

  async function loadOptions() {
    try {
      const savedOptions = await chrome.storage.local.get(DEFAULT_OPTIONS);
      fillForm(normalizeSavedOptions(savedOptions));
      setStatus("", "success");
    } catch (error) {
      console.error("读取配置失败：", error);
      fillForm(DEFAULT_OPTIONS);
      setStatus("读取配置失败，请刷新页面后重试。", "error");
    }
  }

  async function saveOptions(event) {
    event.preventDefault();
    setSaving(true);

    try {
      const options = readForm();
      validateOptions(options);
      await chrome.storage.local.set(options);
      setStatus("配置已保存。", "success");
    } catch (error) {
      console.error("保存配置失败：", error);
      setStatus(error.message || "保存配置失败，请稍后重试。", "error");
    } finally {
      setSaving(false);
    }
  }

  document.addEventListener("DOMContentLoaded", loadOptions);
  form.addEventListener("submit", saveOptions);
}());
