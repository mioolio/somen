<script setup>
/** 边界：当前工作账号的好友资料查看；数据来自独立资料 API，不发送消息。 */
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { RefreshCw } from 'lucide-vue-next';
import { workspaceRequest } from '../../api/workspace.js';
import { useContacts } from '../../composables/use-contacts.js';
import ContactPicker from '../../components/ContactPicker.vue';
import './contacts.css';
const { contacts, contactId, loading, error: listError, load } = useContacts();
const profile = ref(null);
const busy = ref(false);
const error = ref('');
const fields = computed(() => {
  const { nickname, username, alias, remark, country, province, city, addedDate } = profile.value;
  return [
    ['昵称', nickname], ['用户名', username], ['微信号', alias], ['备注', remark],
    ['地区', [country, province, city].filter(Boolean).join(' · ')], ['添加时间', addedDate],
  ];
});
let profileRequest;
async function readProfile(refresh = false) {
  profileRequest?.abort();
  if (!refresh) profile.value = null;
  error.value = '';
  if (!contactId.value) { busy.value = false; return; }
  const request = new AbortController();
  profileRequest = request;
  busy.value = true;
  try {
    const query = new URLSearchParams({ contactId: contactId.value });
    if (refresh) query.set('refresh', '1');
    const result = await workspaceRequest(`/contacts/profile?${query}`, { signal: request.signal, timeout: 25000 });
    if (!request.signal.aborted) profile.value = result;
  } catch (cause) {
    if (!request.signal.aborted) error.value = cause.message;
  } finally {
    if (!request.signal.aborted) busy.value = false;
  }
}
watch(contactId, () => readProfile());
onBeforeUnmount(() => profileRequest?.abort());
</script>

<template>
  <div class="wx-contact-page">
    <h1>好友资料</h1>
    <div class="wx-contact-toolbar">
      <ContactPicker v-model="contactId" :contacts="contacts" :disabled="loading" />
      <button class="button button-secondary" :disabled="loading" @click="load({ refresh: true })">
        <RefreshCw :size="16" :class="{ spinning: loading }" />刷新好友
      </button>
    </div>
    <p v-if="listError" role="alert" class="wx-contact-error">{{ listError }}</p>
    <section class="surface wx-contact-profile" :aria-busy="busy">
      <div class="wx-contact-profile-actions">
        <button class="button button-secondary" :disabled="!contactId || busy" @click="readProfile(true)">
          <RefreshCw :size="16" :class="{ spinning: busy }" />刷新资料
        </button>
      </div>
      <p v-if="error" role="alert" class="wx-contact-error">{{ error }}</p>
      <div v-if="profile" class="wx-contact-details">
        <img v-if="profile.avatar?.smallUrl || profile.avatar?.bigUrl" class="wx-contact-avatar" :src="profile.avatar.smallUrl || profile.avatar.bigUrl" alt="头像" />
        <dl>
          <div v-for="[label, value] in fields" :key="label">
            <dt>{{ label }}</dt><dd>{{ value || '—' }}</dd>
          </div>
        </dl>
      </div>
      <p v-else-if="!error" class="wx-contact-empty" role="status">{{ busy || loading ? '读取中' : '请选择好友' }}</p>
    </section>
  </div>
</template>
