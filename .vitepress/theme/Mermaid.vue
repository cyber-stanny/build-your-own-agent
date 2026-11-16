<script setup>
// 在浏览器里把 mermaid 代码画成图。mermaid 体积大，只在页面上真有图时才加载。
import { onMounted, ref, watch } from 'vue';
import { useData } from 'vitepress';

const props = defineProps({ code: { type: String, required: true } });
const { isDark } = useData();
const svg = ref('');
let count = 0;

async function render() {
  const { default: mermaid } = await import('mermaid');
  mermaid.initialize({ startOnLoad: false, theme: isDark.value ? 'dark' : 'default' });
  const id = `mermaid-${Math.random().toString(36).slice(2)}-${count++}`;
  svg.value = (await mermaid.render(id, decodeURIComponent(props.code))).svg;
}

onMounted(render);
watch(isDark, render);
</script>

<template>
  <div class="mermaid-diagram" v-html="svg" />
</template>

<style scoped>
.mermaid-diagram {
  margin: 16px 0;
  overflow-x: auto;
  text-align: center;
}
</style>
