import { Button, Group, Stack, Text, TextInput } from "@mantine/core";
import { useAtom } from "jotai";
import { workspaceAtom } from "@/features/user/atoms/current-user-atom.ts";
import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { updateWorkspace } from "@/features/workspace/services/workspace-service.ts";
import { notifications } from "@mantine/notifications";

export default function AiProviderSettings() {
  const { t } = useTranslation();
  const [workspace, setWorkspace] = useAtom(workspaceAtom);
  const [baseUrl, setBaseUrl] = useState(
    workspace?.settings?.ai?.providerBaseUrl || "",
  );
  const [model, setModel] = useState(
    workspace?.settings?.ai?.providerModel || "",
  );
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    setSaving(true);
    try {
      const updatedWorkspace = await updateWorkspace({
        aiProviderBaseUrl: baseUrl.trim(),
        aiProviderModel: model.trim(),
      });
      setWorkspace(updatedWorkspace);
      notifications.show({ message: t("AI provider settings saved") });
    } catch (err) {
      notifications.show({
        message: err?.response?.data?.message,
        color: "red",
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Stack gap="xs">
      <Text size="md">{t("AI provider")}</Text>
      <Text size="sm" c="dimmed">
        {t(
          "Point AI text actions at your own OpenAI-compatible endpoint (Ollama, llama.cpp, etc).",
        )}
      </Text>

      <TextInput
        label={t("Base URL")}
        placeholder="http://192.168.1.50:11434"
        value={baseUrl}
        onChange={(e) => setBaseUrl(e.currentTarget.value)}
      />

      <TextInput
        label={t("Model")}
        placeholder="qwen3:27b"
        value={model}
        onChange={(e) => setModel(e.currentTarget.value)}
      />

      <Group justify="flex-end">
        <Button onClick={handleSave} loading={saving} size="xs">
          {t("Save")}
        </Button>
      </Group>
    </Stack>
  );
}
