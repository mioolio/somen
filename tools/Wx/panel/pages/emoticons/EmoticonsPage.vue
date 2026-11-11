<script setup>
/** 边界：查看和刷新当前工作微信共享的表情目录。 */
import { useWorkspace } from '../../composables/use-workspace.js';
import WorkspaceEmoticons from '../../components/WorkspaceEmoticons.vue';
import '../../styles/workspace.css';
import '../../styles/workspace-messages.css';

const { bindingKey, error } = useWorkspace();
</script>

<template>
  <div>
    <p v-if="error" class="wx-work-error" role="alert">{{ error }}</p>
    <WorkspaceEmoticons title="表情包" :binding-key="bindingKey" browse-only />
  </div>
</template>
