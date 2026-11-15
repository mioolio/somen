<script setup>
/** 边界：单条真实动态、媒体和用户明确输入的互动；不自行采集或发起请求。 */
import { ref } from 'vue';
import ContactAvatar from '../../components/ContactAvatar.vue';
import MomentMedia from './MomentMedia.vue';
defineProps({ post: { type: Object, required: true }, author: Object, busy: Boolean, canLike: Boolean, canComment: Boolean, canCheckDeletion: Boolean });
defineEmits(['like', 'comment', 'checkLike', 'checkDeletion']);
const content = ref('');
const formatTime = value => new Date(value).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
</script>

<template>
  <article class="wx-moment-card">
    <ContactAvatar :src="author?.avatarUrl || post.avatarUrl" />
    <div class="wx-moment-content">
      <header class="wx-moment-byline">
        <div class="wx-moment-author">
          <strong>{{ author?.displayName || post.authorName || post.author }}</strong>
          <span v-if="post.deleted" class="wx-moment-deleted">已删除</span>
        </div>
        <time>{{ formatTime(post.createdAt) }}</time>
      </header>
      <p v-if="post.text" class="wx-moment-text">{{ post.text }}</p>
      <MomentMedia v-if="post.media?.length" :media="post.media" />
      <div v-if="post.likes?.length || post.comments?.length" class="wx-moment-replies">
        <p v-if="post.likes?.length">赞：{{ post.likes.map(like => like.isSelf ? '我' : like.authorName || like.author).join('、') }}</p>
        <ol v-if="post.comments?.length" class="wx-moment-comments"><li v-for="(comment, index) in post.comments" :key="comment.id || index"><strong>{{ comment.authorName || comment.author }}</strong>：{{ comment.content }}</li></ol>
      </div>
      <div v-if="canLike || canComment || canCheckDeletion" class="wx-moment-actions">
        <button v-if="canLike && post.likeSubmitted && !post.likedBySelf" type="button" class="wx-text-button" :disabled="busy" @click="$emit('checkLike')">核对点赞</button>
        <button v-else-if="canLike" type="button" class="wx-text-button" :disabled="busy || post.likedBySelf" @click="$emit('like')">{{ post.likedBySelf ? '已点赞' : '点赞' }}</button>
        <div v-if="canComment" class="wx-moment-comment">
          <input v-model="content" placeholder="评论" aria-label="评论" :disabled="busy" />
          <button type="button" class="wx-text-button" :disabled="busy || !content.trim()" @click="$emit('comment', content, () => { content = ''; })">评论</button>
        </div>
        <button v-if="canCheckDeletion" type="button" class="wx-text-button" :disabled="busy" @click="$emit('checkDeletion')">核对删除</button>
      </div>
      <p v-if="post.likeResult || post.deletionResult" class="wx-moments-receipt" role="status">{{ post.likeResult || post.deletionResult }}</p>
    </div>
  </article>
</template>
