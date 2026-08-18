<template>
  <div class="app-page">
    <TimelinePicker
      v-model="date"
      v-model:time="time"
      :timestamps="timestamps"
      @change="handleChange"
    />
  </div>
</template>

<script setup>
import { ref } from 'vue'
import { timestampsEvery6Min } from './mock/index.js'
import TimelinePicker from './components/timeline-picker/TimelinePicker.vue'

const timestamps = timestampsEvery6Min.timestamps
const date = ref('2026-08-14')
const time = ref('00:00:00')

const handleChange = (payload) => {
  console.log('TimelinePicker change:', payload)
}
</script>

<style scoped>
.app-page {
  min-height: 100%;
  padding: 40px 24px;
  background: #f8fafc;
  display: flex;
  justify-content: center;
  align-items: flex-start;
}

.app-page :deep(.timeline-picker) {
  max-width: 1152px;
}
</style>
