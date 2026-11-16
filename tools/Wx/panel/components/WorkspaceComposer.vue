<script setup>
/** 边界：文字、图片和表情包输入方式；草稿文件只在本页内存中。 */
import { ref, computed, watch, onBeforeUnmount } from 'vue';
const props = defineProps({ enabled: Boolean, busy: Boolean, capabilities: { type: Object, required: true },
  sendScope: { type: Object, required: true }, receipt: Object, error: String });
const emit = defineEmits(['text', 'image']);
const mode = ref('text');
const emoticonsOpened = ref(false);
const editing = computed(() => mode.value !== 'emoticons');
const text = ref('');
const file = ref(null);
const preview = ref('');
const fileError = ref('');
const fileInput = ref(null);
const reading = ref(false);
const capability = computed(() => props.capabilities[mode.value] === true);
const textBytes = computed(() => new TextEncoder().encode(text.value).length);
const textInvalid = computed(() => text.value.includes('\0') || !text.value.isWellFormed() || textBytes.value > 1024);
const ready = computed(() => editing.value && props.enabled && !reading.value && capability.value && (mode.value === 'text' ? Boolean(text.value.trim()) && !textInvalid.value : Boolean(file.value)));
const receiptLabel = computed(() => ({ sent: '已发送', submitted: '已提交', unknown: '发送结果未确认', failed: '未发送', pending: '发送中' })[props.receipt?.status] || '');
function showEmoticons() {
  emoticonsOpened.value = true;
  mode.value = 'emoticons';
}
function clearImage() {
  if (preview.value) URL.revokeObjectURL(preview.value);
  file.value = null;
  preview.value = '';
  fileError.value = '';
  if (fileInput.value) fileInput.value.value = '';
}
function pickImage(event) {
  const selected = event.target.files?.[0];
  clearImage();
  if (!selected) return;
  if (!/^image\/(png|jpeg|gif|webp|bmp)$/.test(selected.type)) { fileError.value = '请选择 PNG、JPEG、GIF、WebP 或 BMP'; return; }
  if (selected.size > 12 * 1024 * 1024) { fileError.value = '图片不能超过 12 MiB'; return; }
  file.value = selected;
  preview.value = URL.createObjectURL(selected);
}
async function submit() {
  if (!ready.value) return;
  const scope = props.sendScope;
  if (mode.value === 'text') { emit('text', text.value, scope); return; }
  reading.value = true;
  const selected = file.value;
  try {
    const dataUrl = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error('图片读取失败'));
      reader.readAsDataURL(selected);
    });
    if (selected === file.value && props.enabled) emit('image', { dataUrl, fileName: selected.name }, scope);
  } catch (failure) { fileError.value = failure.message; }
  finally { reading.value = false; }
}
let clearedRequestId;
watch(() => props.receipt, value => {
  if (!['sent', 'submitted'].includes(value?.status) || value.requestId === clearedRequestId) return;
  clearedRequestId = value.requestId;
  if (value.kind === 'text') text.value = '';
  if (value.kind === 'image') clearImage();
});
onBeforeUnmount(clearImage);
</script>

<template>
  <section class="wx-work-composer" aria-label="编写消息">
    <div class="wx-work-tabs" role="group" aria-label="消息类型">
      <button type="button" :aria-pressed="mode === 'text'" :class="{ selected: mode === 'text' }" @click="mode = 'text'">文字</button>
      <button type="button" :aria-pressed="mode === 'image'" :class="{ selected: mode === 'image' }" @click="mode = 'image'">图片</button>
      <button type="button" :aria-pressed="mode === 'emoticons'" :class="{ selected: mode === 'emoticons' }" @click="showEmoticons">表情包</button>
    </div>
    <div v-if="emoticonsOpened" v-show="!editing">
      <slot name="emoticons" />
    </div>
    <template v-if="editing && capability">
      <textarea v-if="mode === 'text'" v-model="text" class="wx-work-message" aria-label="消息" placeholder="消息" :disabled="busy" maxlength="1024"></textarea>
      <div v-else class="wx-work-image-draft">
        <input ref="fileInput" type="file" accept="image/png,image/jpeg,image/gif,image/webp,image/bmp"
          class="sr-only" aria-label="选择图片" :disabled="busy" @change="pickImage" />
        <div v-if="file" class="wx-work-image-preview">
          <img :src="preview" :alt="file.name" />
          <span>{{ file.name }}</span>
          <button type="button" class="wx-text-button" :disabled="busy" @click="clearImage">移除图片</button>
        </div>
        <button v-else type="button" class="wx-work-image-pick" :disabled="busy" @click="fileInput?.click()">选择图片</button>
      </div>
    </template>
    <p v-else-if="editing" class="wx-work-empty">{{ mode === 'text' ? '文字发送暂不可用' : '图片发送暂不可用' }}</p>
    <p v-if="error || (mode === 'image' && fileError)" class="wx-work-error" role="alert">{{ error || fileError }}</p>
    <p v-else-if="mode === 'text' && textInvalid" class="wx-work-error" role="alert">文字上限为 1024 UTF-8 字节</p>
    <div class="wx-work-compose-footer">
      <span class="wx-work-receipt" aria-live="polite">{{ receiptLabel }}</span>
      <button v-if="editing" class="button button-primary" type="button" :disabled="!ready" @click="submit">{{ busy ? '发送中' : '发送' }}</button>
    </div>
  </section>
</template>
