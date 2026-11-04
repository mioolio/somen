<script setup>
/** 边界：当前工作账号的好友资料查看；数据来自独立资料 API，不发送消息。 */
import { ref, watch } from 'vue';
import { RefreshCw } from 'lucide-vue-next';
import { workspaceRequest } from '../../api/workspace.js';
import { useContacts } from '../../composables/use-contacts.js';
import ContactPicker from '../../components/ContactPicker.vue';
import './contacts.css';
const { contacts, contactId, loading, error: listError, load } = useContacts();
const profile = ref(null), busy = ref(false), error = ref('');
let revision = 0;
async function readProfile({ refresh = false } = {}) {
  const current = ++revision; profile.value = null; error.value = ''; busy.value = false;
  if (!contactId.value) return;
  busy.value = true;
  try {
    const result = await workspaceRequest(`/contacts/profile?contactId=${encodeURIComponent(contactId.value)}${refresh ? '&refresh=1' : ''}`, { timeout: 25000 });
    if (current === revision) profile.value = result;
  } catch (cause) { if (current === revision) error.value = cause.message; }
  finally { if (current === revision) busy.value = false; }
}
watch(contactId, () => readProfile());
</script>

<template>
  <div class="wx-contact-page">
    <header><h1>好友资料</h1><button class="button button-secondary" :disabled="loading || busy" @click="load({ refresh: true })"><RefreshCw :size="16" />刷新好友</button></header>
    <div class="wx-contact-toolbar"><ContactPicker v-model="contactId" :contacts="contacts" :disabled="loading || busy" /><button class="button button-secondary" :disabled="!contactId || busy" @click="readProfile({ refresh: true })">读取资料</button></div>
    <p v-if="error || listError" role="alert" class="wx-contact-error">{{ error || listError }}</p>
    <section v-if="profile" class="surface wx-contact-profile">
      <img v-if="profile.avatar?.smallUrl || profile.avatar?.bigUrl" class="wx-contact-avatar" :src="profile.avatar.smallUrl || profile.avatar.bigUrl" alt="头像" />
      <dl><div><dt>昵称</dt><dd>{{ profile.nickname || '—' }}</dd></div><div><dt>用户名</dt><dd>{{ profile.username }}</dd></div><div><dt>微信号</dt><dd>{{ profile.alias || '—' }}</dd></div><div><dt>备注</dt><dd>{{ profile.remark || '—' }}</dd></div><div><dt>地区</dt><dd>{{ [profile.country, profile.province, profile.city].filter(Boolean).join(' · ') || '—' }}</dd></div><div><dt>添加时间</dt><dd>{{ profile.addedDate || '—' }}</dd></div></dl>
    </section>
    <p v-else-if="busy || loading" class="wx-contact-empty" role="status">读取中</p>
  </div>
</template>
