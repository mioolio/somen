<script setup>
/** 边界：选择已读取的好友；与工作实例选择、发送目标绑定无关。 */
defineProps({ contacts: { type: Array, default: () => [] }, disabled: Boolean });
const contactId = defineModel({ type: String, default: '' });
</script>

<template>
  <label class="wx-contact-picker">好友<select v-model="contactId" :disabled="disabled"><option value="">选择好友</option><option v-for="contact in contacts" :key="contact.id" :value="contact.id">{{ contact.displayName }}</option></select></label>
</template>

<style scoped>
.wx-contact-picker{display:flex;align-items:center;gap:12px;font-size:14px}.wx-contact-picker select{min-width:200px;border:1px solid var(--border,#dde4ec);border-radius:8px;padding:9px 12px;background:white;color:inherit;font:inherit}
</style>
