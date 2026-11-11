<script setup>
/** 边界：选择已读取的好友；与工作实例选择、发送目标绑定无关。 */
defineProps({ contacts: { type: Array, default: () => [] }, disabled: Boolean });
const contactId = defineModel({ type: String, default: '' });
</script>

<template>
  <label class="wx-contact-picker">
    <span>好友</span>
    <select v-model="contactId" :disabled="disabled">
      <option value="">选择好友</option>
      <option v-for="contact in contacts" :key="contact.id" :value="contact.id">{{ contact.displayName }}</option>
    </select>
  </label>
</template>

<style scoped>
.wx-contact-picker { display: flex; align-items: center; gap: 12px; min-width: 0; max-width: 100%; font-size: 14px; }
.wx-contact-picker span { flex: 0 0 auto; }
.wx-contact-picker select { width: 220px; min-width: 0; min-height: 42px; border: 1px solid var(--color-border); border-radius: 9px; padding: 0 12px; background: white; color: inherit; font: inherit; text-overflow: ellipsis; }
</style>
