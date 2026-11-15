<script setup>
/** 边界：微信各页共用历史工作台的页面标题与可选文字操作。 */
import '../styles/wechat-page.css';

defineProps({ title: { type: String, required: true } });
</script>

<template>
  <section class="wx-page" :aria-label="title">
    <header class="wx-page-heading">
      <div>
        <h1>{{ title }}</h1>
        <slot name="subtitle" />
      </div>
      <slot name="actions" />
    </header>
    <slot />
  </section>
</template>
