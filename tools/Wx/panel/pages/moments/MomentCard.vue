<script setup>
/** 边界：单条真实动态、媒体和用户明确输入的互动；不自行采集或发起请求。 */
import { ref } from 'vue';
defineProps({ post: { type: Object, required: true }, busy: Boolean, canLike: Boolean, canComment: Boolean });
defineEmits(['like', 'comment']);
const content = ref('');
const formatTime = value => new Date(value).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
const mediaUrl = value => /^https?:\/\//i.test(value) ? value : undefined;
</script>

<template>
  <article class="surface wx-moment-card">
    <header><strong>{{ post.authorName || post.author }}</strong><time>{{ formatTime(post.createdAt) }}</time></header>
    <p v-if="post.text" class="wx-moment-text">{{ post.text }}</p>
    <div v-if="post.media?.length" class="wx-moment-media"><a v-for="(media, index) in post.media" :key="media.id || index" :href="mediaUrl(media.url)" target="_blank" rel="noreferrer">{{ media.title || `媒体 ${index + 1}` }}</a></div>
    <div v-if="post.likes?.length" class="wx-moment-likes">赞：{{ post.likes.map(like => like.authorName || like.author).join('、') }}</div>
    <ol v-if="post.comments?.length" class="wx-moment-comments"><li v-for="(comment, index) in post.comments" :key="comment.id || index"><strong>{{ comment.authorName || comment.author }}</strong>：{{ comment.content }}</li></ol>
    <div class="wx-moment-actions"><button class="button button-secondary" :disabled="busy || !canLike || post.likedBySelf || post.likeSubmitted" @click="$emit('like')">{{ post.likedBySelf ? '已点赞' : post.likeSubmitted ? '已提交' : '点赞' }}</button><input v-model="content" placeholder="评论" aria-label="评论" :disabled="busy || !canComment" /><button class="button button-secondary" :disabled="busy || !canComment || !content.trim()" @click="$emit('comment', content, () => { content = ''; })">评论</button></div>
  </article>
</template>
