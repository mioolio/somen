<script setup>
/** 边界：点击选择工作列表中的联系人；仅在唯一联系人时请求绑定发送对象。 */
import { computed, ref, watch } from 'vue';
import { UsersRound, Check, RefreshCw } from 'lucide-vue-next';
const props = defineProps({ contacts: { type: Array, required: true }, targetId: { type: String, default: '' }, busy: Boolean, active: Boolean });
const emit = defineEmits(['load', 'select']);
const query = ref('');
const selectedId = ref('');
const selection = computed(() => selectedId.value || props.targetId);
const visible = computed(() => {
  const term = query.value.trim().toLocaleLowerCase();
  return term ? props.contacts.filter(contact => `${contact.displayName} ${contact.id}`.toLocaleLowerCase().includes(term)) : props.contacts;
});
watch(() => props.contacts, rows => {
  if (!rows.some(contact => contact.id === selectedId.value)) selectedId.value = '';
});
function select(contact) {
  selectedId.value = contact.id;
  if (props.contacts.length === 1 && !props.busy && props.active && props.targetId !== contact.id) emit('select', contact);
}
</script>

<template>
  <section class="wx-work-contacts surface">
    <div class="wx-work-section-title">
      <h2>联系人 <span v-if="contacts.length" class="wx-work-count">{{ contacts.length }}</span></h2>
      <button class="wx-work-text-button" :disabled="busy || !active" @click="$emit('load')"><RefreshCw :size="14" />刷新联系人</button>
    </div>
    <input v-if="contacts.length > 5" v-model="query" class="wx-work-input" type="search" aria-label="搜索联系人" placeholder="搜索联系人" />
    <ul v-if="visible.length" class="wx-work-contact-list">
      <li v-for="contact in visible" :key="contact.id" v-memo="[contact.displayName, selection === contact.id, targetId === contact.id]">
        <button type="button" class="wx-work-contact-button" :aria-pressed="selection === contact.id" @click="select(contact)">
          <span class="wx-work-contact-avatar"><UsersRound :size="18" /></span>
          <span class="wx-work-contact-name"><strong>{{ contact.displayName }}</strong><small>{{ contact.id }}</small></span>
          <span v-if="targetId === contact.id" class="wx-work-selected"><Check :size="14" />发送对象</span>
          <span v-else-if="selection === contact.id" class="wx-work-selected"><Check :size="14" />已选择</span>
        </button>
      </li>
    </ul>
    <p v-else class="wx-work-empty">{{ contacts.length ? '无匹配联系人' : '暂无联系人' }}</p>
    <p v-if="contacts.length > 1 && selection" class="wx-work-contact-status" role="status">当前列表有多个联系人，发送未启用</p>
  </section>
</template>
