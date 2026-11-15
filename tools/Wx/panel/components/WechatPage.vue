<script setup>
/** 边界：微信各页共用的标题、面板和滚动容器样式。 */
import '../styles/wechat-page.css';

defineProps({ title: { type: String, required: true } });
</script>

<template>
  <div class="wx-page" :class="{ 'wx-page-split': $slots.sidebar }">
    <slot name="sidebar" />
    <section class="wx-page-content" :aria-label="title">
      <header class="wx-page-heading">
        <slot name="leading" />
        <h1>{{ title }}</h1>
        <slot name="actions" />
      </header>
      <slot />
    </section>
  </div>
</template>
