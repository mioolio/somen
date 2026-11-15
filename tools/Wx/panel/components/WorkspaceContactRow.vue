<script setup>
/** 边界：最近聊天和联系人的共用列表行，选择动作由工作页处理。 */
import ContactAvatar from './ContactAvatar.vue';

defineProps({ contact: { type: Object, required: true }, selected: Boolean });
defineEmits(['select']);
</script>

<template>
  <li>
    <button type="button" class="wx-work-contact-button" :aria-pressed="selected" @click="$emit('select', contact.id)">
      <ContactAvatar :src="contact.avatarUrl" />
      <span class="wx-work-contact-name">
        <strong>{{ contact.displayName }}</strong>
        <small v-if="contact.alias">{{ contact.alias }}</small>
      </span>
    </button>
  </li>
</template>
