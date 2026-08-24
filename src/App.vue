<template>
  <div class="app-page">
    <TimelinePicker
      :timestamps="timestamps"
      @date-change="handleDateChange"
      @time-change="handleTimeChange"
      @range-change="handleRangeChange"
    />
  </div>
</template>

<script setup>
import { timestampsEvery6Min, timestampsEvery3Min, allTimestamps, emptyTimestamps, randomTimestamps } from './mock/index.js'
import TimelinePicker from './components/timeline-picker/TimelinePicker.vue'

const timestamps = timestampsEvery3Min.timestamps

const handleDateChange = (date) => {
  console.log('TimelinePicker date-change:', date)
}

const handleTimeChange = (timestamp) => {
  console.log('TimelinePicker time-change:', timestamp)
}

const handleRangeChange = (payload) => {
  // console.log('TimelinePicker range-change:', payload)
}
</script>

<style scoped>
.app-page {
  min-height: 100vh;
  padding: 24px;
  background: #f8fafc;
  display: flex;
  justify-content: center;
  align-items: center;
}

.app-page :deep(.timeline-picker) {
  max-width: 1152px;
}
</style>
