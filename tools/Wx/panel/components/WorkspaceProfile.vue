<script setup>
/** 边界：按需展示所选会话的头像、公开微信号和好友资料，不显示内部用户名。 */
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue';
import { RefreshCw } from 'lucide-vue-next';
import ContactAvatar from './ContactAvatar.vue';
import { workspaceRequest } from '../api/workspace.js';

const props = defineProps({ chat: { type: Object, required: true } });
const profile = shallowRef(null);
const loading = ref(false);
const error = ref('');
const avatar = computed(() => profile.value?.avatar?.bigUrl || profile.value?.avatar?.smallUrl || props.chat.avatarUrl);
const region = computed(() => [profile.value?.country, profile.value?.province, profile.value?.city].filter(Boolean).join(' · '));
let controller;

async function load(refresh = false) {
  controller?.abort();
  const request = new AbortController();
  controller = request;
  loading.value = true;
  error.value = '';
  try {
    const query = new URLSearchParams({ contactId: props.chat.id });
    if (refresh) query.set('refresh', '1');
    const result = await workspaceRequest(`/contacts/profile?${query}`, { signal: request.signal, timeout: 25000 });
    if (!request.signal.aborted) profile.value = result;
  } catch (cause) {
    if (!request.signal.aborted) error.value = cause.message;
  } finally {
    if (!request.signal.aborted) loading.value = false;
  }
}

onMounted(() => { if (props.chat.isFriend) void load(); });
onBeforeUnmount(() => controller?.abort());
</script>

<template>
  <section class="wx-work-profile" aria-label="联系人资料" :aria-busy="loading">
    <div class="wx-work-profile-summary">
      <ContactAvatar :src="avatar" />
      <div>
        <h2>{{ chat.displayName }}</h2>
        <p v-if="chat.isFriend" class="wx-work-profile-account">微信号 {{ profile?.alias || chat.alias || '未取得' }}</p>
      </div>
      <button v-if="chat.isFriend" type="button" class="wx-work-icon-button" :disabled="loading" aria-label="刷新好友资料" title="刷新好友资料" @click="load(true)">
        <RefreshCw :size="16" :class="{ spinning: loading }" />
      </button>
    </div>
    <p v-if="error" class="wx-work-error" role="alert">{{ error }}</p>
    <p v-if="loading && !profile" class="wx-work-empty" role="status">读取资料中</p>
    <dl v-if="profile">
      <div><dt>昵称</dt><dd>{{ profile.nickname || '—' }}</dd></div>
      <div><dt>备注</dt><dd>{{ profile.remark || '—' }}</dd></div>
      <div><dt>地区</dt><dd>{{ region || '—' }}</dd></div>
      <div><dt>添加时间</dt><dd>{{ profile.addedDate || '—' }}</dd></div>
    </dl>
  </section>
</template>

<style scoped>
.wx-work-profile { flex: 1; min-height: 0; overflow: auto; width: min(100%, 690px); margin-inline: auto; padding: clamp(16px, 4vw, 42px); }
.wx-work-profile-summary { display: flex; align-items: flex-start; gap: 16px; }
.wx-work-profile-summary > div { flex: 1; min-width: 0; }
.wx-work-profile-summary .wx-contact-avatar { width: 64px; height: 64px; }
.wx-work-profile-summary h2 { font-size: 20px; overflow-wrap: anywhere; }
.wx-work-profile-account { margin-top: 6px; color: var(--color-muted); font-size: 13px; overflow-wrap: anywhere; }
.wx-work-profile dl { margin: 24px 0 0; border-top: 1px solid #e3e6e3; }
.wx-work-profile dl > div { display: grid; grid-template-columns: 5em minmax(0, 1fr); gap: 10px; padding: 11px 0; border-bottom: 1px solid #e3e6e3; font-size: 14px; }
.wx-work-profile dt { color: var(--color-muted); }
.wx-work-profile dd { margin: 0; overflow-wrap: anywhere; }
@media (max-width: 560px) { .wx-work-profile-summary .wx-contact-avatar { width: 48px; height: 48px; } }
</style>
