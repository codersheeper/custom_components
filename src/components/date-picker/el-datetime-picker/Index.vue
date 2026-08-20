<script setup>
import { ref, onMounted } from 'vue'
import moment from 'moment'
import StatisticTimePicker from './StatisticTimePicker.vue'

const currentDate = ref(moment().format('YYYY-MM-DD HH:mm:ss'))
const weatherData = ref({})

const createMockData = () => {
  const today = moment()
  return {
    [today.clone().format('YYYY-MM-DD')]: { HI: 5, TS: 3, OHP: 2 },
    [today.clone().subtract(1, 'day').format('YYYY-MM-DD')]: { HI: 1, TS: 4, OHP: 0 },
    [today.clone().subtract(2, 'day').format('YYYY-MM-DD')]: { HI: 0, TS: 2, OHP: 1 },
    [today.clone().subtract(3, 'day').format('YYYY-MM-DD')]: { HI: 3, TS: 0, OHP: 0 },
    [today.clone().subtract(4, 'day').format('YYYY-MM-DD')]: { HI: 2, TS: 2, OHP: 2 },
    [today.clone().subtract(5, 'day').format('YYYY-MM-DD')]: { HI: 0, TS: 5, OHP: 0 },
    [today.clone().subtract(6, 'day').format('YYYY-MM-DD')]: { HI: 4, TS: 1, OHP: 1 },
    [today.clone().subtract(7, 'day').format('YYYY-MM-DD')]: { HI: 0, TS: 0, OHP: 3 },
    [today.clone().subtract(8, 'day').format('YYYY-MM-DD')]: { HI: 1, TS: 3, OHP: 0 },
    [today.clone().subtract(9, 'day').format('YYYY-MM-DD')]: { HI: 2, TS: 0, OHP: 4 }
  }
}

onMounted(() => {
  // 模拟加载数据
  weatherData.value = createMockData()
})
</script>

<template>
  <div style="padding: 50px;">
     <StatisticTimePicker v-model="currentDate" :weather-data="weatherData" />
  </div>
</template>
