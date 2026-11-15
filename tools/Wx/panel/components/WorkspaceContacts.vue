<script setup>
/** 边界：展示同一账号的聊天与好友列表；选择行只改变浏览对象。 */
import { computed, ref } from 'vue';
import { RefreshCw, Search } from 'lucide-vue-next';
import ContactAvatar from './ContactAvatar.vue';

const props = defineProps({ chats: { type: Array, required: true }, selected: String, loading: Boolean, error: String });
defineEmits(['refresh', 'select']);
const query = ref('');
const visible = computed(() => {
  const term = query.value.trim().toLocaleLowerCase();
  return term ? props.chats.filter(({ displayName, alias }) => `${displayName} ${alias ?? ''}`.toLocaleLowerCase().includes(term)) : props.chats;
});
</script>

<template>
  <aside class="wx-work-contacts" aria-label="聊天与联系人" :aria-busy="loading">
    <div class="wx-work-contact-toolbar">
      <label class="wx-work-search">
        <Search :size="16" /><input v-model="query" type="search" aria-label="搜索联系人" placeholder="搜索" />
      </label>
      <button type="button" class="wx-work-icon-button" :disabled="loading" aria-label="刷新联系人" title="刷新联系人" @click="$emit('refresh')">
        <RefreshCw :size="16" :class="{ spinning: loading }" />
      </button>
    </div>
    <p v-if="error" class="wx-work-error" role="alert">{{ error }}</p>
    <p v-if="!visible.length && !error" class="wx-work-empty" role="status">{{ loading ? '读取联系人中' : chats.length ? '无匹配联系人' : '暂无联系人' }}</p>
    <ul v-if="visible.length" class="wx-work-contact-list">
      <li v-for="contact in visible" :key="contact.id" v-memo="[contact, contact.id === selected]">
        <button type="button" class="wx-work-contact-button" :aria-pressed="contact.id === selected" @click="$emit('select', contact.id)">
          <ContactAvatar :src="contact.avatarUrl" />
          <span class="wx-work-contact-name">
            <strong>{{ contact.displayName }}</strong>
            <small v-if="contact.alias">{{ contact.alias }}</small>
          </span>
        </button>
      </li>
    </ul>
  </aside>
</template>
