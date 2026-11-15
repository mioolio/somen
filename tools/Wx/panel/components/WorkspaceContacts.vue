<script setup>
/** 边界：展示同一账号的聊天与好友列表；选择行只改变浏览对象。 */
import { computed, ref, watch } from 'vue';
import ContactAvatar from './ContactAvatar.vue';

const props = defineProps({ chats: { type: Array, required: true }, selected: String, loading: Boolean, error: String, catalogAvailable: Boolean });
defineEmits(['refresh', 'select', 'catalog']);
const collapsed = defineModel('collapsed', { type: Boolean, required: true });
const query = ref('');
const choices = ref({});
const searchChoices = ref({});
const term = computed(() => query.value.trim().toLocaleLowerCase());
const names = { friend: '好友', group: '群聊', official: '公众号', enterprise: '企业账号', service: '系统服务', other: '其他' };
const groups = computed(() => {
  const entries = Object.fromEntries(Object.keys(names).map(kind => [kind, []]));
  for (const contact of props.chats) {
    if (!term.value || `${contact.displayName} ${contact.alias ?? ''}`.toLocaleLowerCase().includes(term.value)) entries[contact.kind].push(contact);
  }
  return Object.entries(entries).filter(([, rows]) => rows.length);
});
const expanded = kind => term.value ? (searchChoices.value[kind] ?? true) : (choices.value[kind] ?? kind === 'friend');
function toggle(kind) {
  const activeChoices = term.value ? searchChoices : choices;
  activeChoices.value[kind] = !expanded(kind);
}
watch(term, () => { searchChoices.value = {}; });
</script>

<template>
  <aside class="wx-work-contacts surface" aria-label="聊天与联系人" :aria-busy="loading">
    <header class="wx-work-section-title wx-work-contact-heading">
      <h2>联系人</h2>
      <button type="button" class="wx-text-button" :aria-expanded="!collapsed" aria-controls="wx-work-contact-pane" @click="collapsed = !collapsed">{{ collapsed ? '展开' : '折叠' }}</button>
    </header>
    <div v-show="!collapsed" id="wx-work-contact-pane" class="wx-work-contact-pane">
      <div class="wx-work-contact-toolbar">
        <label class="wx-work-search">
          <input v-model="query" type="search" aria-label="搜索联系人" placeholder="搜索" />
        </label>
        <button type="button" class="wx-text-button" :disabled="loading" aria-label="刷新联系人" @click="$emit('refresh')">刷新</button>
      </div>
      <p v-if="error" class="wx-work-error" role="alert">{{ error }}</p>
      <p v-if="!groups.length && !error" class="wx-work-empty" role="status">{{ loading ? '读取联系人中' : chats.length ? '无匹配联系人' : '暂无联系人' }}</p>
      <div v-if="groups.length" class="wx-work-contact-groups">
        <section v-for="[kind, rows] in groups" :key="kind">
          <button type="button" class="wx-work-contact-group" :aria-controls="`wx-work-contact-${kind}`" :aria-expanded="expanded(kind)" @click="toggle(kind)">{{ names[kind] }} <small>{{ rows.length }}</small></button>
          <ul v-show="expanded(kind)" :id="`wx-work-contact-${kind}`" class="wx-work-contact-list">
            <li v-for="contact in expanded(kind) ? rows : []" :key="contact.id" v-memo="[contact, contact.id === selected]">
              <button type="button" class="wx-work-contact-button" :aria-pressed="contact.id === selected" @click="$emit('select', contact.id)">
                <ContactAvatar :src="contact.avatarUrl" />
                <span class="wx-work-contact-name">
                  <strong>{{ contact.displayName }}</strong>
                  <small v-if="contact.alias">{{ contact.alias }}</small>
                </span>
              </button>
            </li>
          </ul>
        </section>
      </div>
    </div>
    <footer class="wx-work-contact-footer"><button type="button" class="wx-text-button" :disabled="!catalogAvailable" @click="$emit('catalog')">表情包</button></footer>
  </aside>
</template>
