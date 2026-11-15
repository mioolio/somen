<script setup>
/** 边界：最近聊天按活动排序，联系人按分类及拼音首字母排列。 */
import { computed, ref, watch } from 'vue';
import WorkspaceContactRow from './WorkspaceContactRow.vue';
import { contactSections } from '../utils/contact-order.js';

const props = defineProps({ chats: { type: Array, required: true }, recent: { type: Array, required: true }, selected: String, loading: Boolean, error: String });
defineEmits(['refresh', 'select', 'catalog']);
const collapsed = defineModel('collapsed', { type: Boolean, required: true });
const mode = defineModel('mode', { type: String, required: true });
const query = ref('');
const choices = ref({});
const searchChoices = ref({});
const term = computed(() => query.value.trim().toLocaleLowerCase());
const names = { friend: '好友', group: '群聊', official: '公众号', enterprise: '企业账号', service: '系统服务', other: '其他' };
const matches = contact => !term.value || `${contact.displayName} ${contact.alias ?? ''}`.toLocaleLowerCase().includes(term.value);
const recentRows = computed(() => props.recent.filter(matches));
const groups = computed(() => {
  const entries = Object.fromEntries(Object.keys(names).map(kind => [kind, []]));
  for (const contact of props.chats.filter(matches)) entries[contact.kind].push(contact);
  return Object.entries(entries).filter(([, rows]) => rows.length)
    .map(([kind, rows]) => ({ kind, count: rows.length, sections: contactSections(rows) }));
});
const expanded = kind => term.value ? (searchChoices.value[kind] ?? true) : (choices.value[kind] ?? kind === 'friend');
function toggle(kind) {
  const activeChoices = term.value ? searchChoices : choices;
  activeChoices.value[kind] = !expanded(kind);
}
watch(term, () => { searchChoices.value = {}; });
watch(mode, () => { query.value = ''; });
</script>

<template>
  <aside class="wx-work-contacts surface" aria-label="聊天与联系人" :aria-busy="loading">
    <header class="wx-work-section-title wx-work-contact-heading">
      <div v-if="!collapsed" class="wx-work-tabs" role="group" aria-label="工作列表">
        <button type="button" :aria-pressed="mode === 'recent'" :class="{ selected: mode === 'recent' }" @click="mode = 'recent'">最近聊天</button>
        <button type="button" :aria-pressed="mode === 'contacts'" :class="{ selected: mode === 'contacts' }" @click="mode = 'contacts'">联系人</button>
      </div>
      <h2 v-else>{{ mode === 'recent' ? '最近聊天' : '联系人' }}</h2>
      <button type="button" class="wx-text-button wx-work-collapse" :aria-label="collapsed ? '展开列表' : '折叠列表'"
        :aria-expanded="!collapsed" aria-controls="wx-work-contact-pane" @click="collapsed = !collapsed"><span class="wx-work-chevron" aria-hidden="true"></span></button>
    </header>
    <div v-show="!collapsed" id="wx-work-contact-pane" class="wx-work-contact-pane">
      <div class="wx-work-contact-toolbar">
        <label class="wx-work-search">
          <input v-model="query" type="search" :aria-label="mode === 'recent' ? '搜索最近聊天' : '搜索联系人'" placeholder="搜索" />
        </label>
        <button type="button" class="wx-text-button" :disabled="loading" aria-label="刷新列表" @click="$emit('refresh')">刷新</button>
      </div>
      <p v-if="error" class="wx-work-error" role="alert">{{ error }}</p>
      <div class="wx-work-contact-groups">
        <template v-if="mode === 'recent'">
          <ul v-if="recentRows.length" class="wx-work-contact-list wx-work-recent-list">
            <WorkspaceContactRow v-for="contact in recentRows" :key="contact.id" :contact="contact" :selected="contact.id === selected" @select="$emit('select', $event)" />
          </ul>
          <p v-else-if="!error" class="wx-work-empty" role="status">{{ loading ? '读取中' : recent.length ? '无匹配聊天' : '暂无最近聊天' }}</p>
        </template>
        <template v-else>
          <p v-if="!groups.length && !error" class="wx-work-empty" role="status">{{ loading ? '读取联系人中' : chats.length ? '无匹配联系人' : '暂无联系人' }}</p>
          <section v-for="{ kind, count, sections } in groups" :key="kind">
            <button type="button" class="wx-work-contact-group" :aria-controls="`wx-work-contact-${kind}`" :aria-expanded="expanded(kind)" @click="toggle(kind)">
              <span class="wx-work-chevron" aria-hidden="true"></span><span>{{ names[kind] }}</span><small>{{ count }}</small>
            </button>
            <div v-show="expanded(kind)" :id="`wx-work-contact-${kind}`" class="wx-work-contact-directory">
              <template v-if="expanded(kind)">
                <section v-for="[letter, rows] in sections" :key="letter">
                  <h3 class="wx-work-contact-letter">{{ letter }}</h3>
                  <ul class="wx-work-contact-list">
                    <WorkspaceContactRow v-for="contact in rows" :key="contact.id" :contact="contact" :selected="contact.id === selected" @select="$emit('select', $event)" />
                  </ul>
                </section>
              </template>
            </div>
          </section>
        </template>
      </div>
    </div>
    <footer class="wx-work-contact-footer"><button type="button" class="wx-text-button" @click="$emit('catalog')">表情包</button></footer>
  </aside>
</template>
