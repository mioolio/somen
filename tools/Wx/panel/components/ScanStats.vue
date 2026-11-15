<script setup>
/** 边界：扫描汇总展示；数值完全来自后端快照，不以界面行数替代实例数。 */
import { computed } from 'vue';
const props = defineProps({ snapshot: { type: Object, default: null }, loading: Boolean });
const stats = computed(() => [
  { label: '微信实例', value: props.snapshot?.confirmedInstanceCount },
  { label: '进程', value: props.snapshot?.processCount },
  { label: '已识别', value: props.snapshot?.identifiedCount },
  { label: '待识别', value: props.snapshot ? Math.max(0, props.snapshot.instanceCount - props.snapshot.identifiedCount) : undefined },
]);
</script>

<template>
  <div class="scan-stats" aria-label="本机微信识别汇总" :aria-busy="loading">
    <article v-for="stat in stats" :key="stat.label" class="stat-card surface">
      <div class="stat-heading">{{ stat.label }}</div>
      <div class="stat-value">{{ stat.value ?? '—' }}</div>
    </article>
  </div>
</template>
