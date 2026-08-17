<template>
  <div class="calendar-container">
    <el-card class="calendar-card">
      <template #header>
        <div class="card-header">
          <span>天气事件统计</span>
        </div>
      </template>

      <Teleport to=".custom-calendar-popper .el-date-picker__header" v-if="isVisible && isMounted">
        <div class="legend-teleported">
          <div class="legend-item">
            <span class="color-dot hail"></span>
            <span>冰雹</span>
          </div>
          <div class="legend-item">
            <span class="color-dot thunderstorm"></span>
            <span>雷暴</span>
          </div>
          <div class="legend-item">
            <span class="color-dot tornado"></span>
            <span>龙卷</span>
          </div>
        </div>
      </Teleport>

      <el-date-picker
        v-model="currentDate"
        type="datetime"
        placeholder="选择日期"
        format="YYYY-MM-DD"
        value-format="YYYY-MM-DD HH:mm:ss"
        class="custom-date-picker"
        popper-class="custom-calendar-popper"
        :teleported="false"
        :clearable="false"
        :disabled-date="disabledDate"
        @visible-change="handleVisibleChange"
        @panel-change="handlePanelChange"
      >
        <template #default="{ date, isCurrent, isToday }">
          <div class="cell" :class="{ current: isCurrent, today: isToday, disabled: disabledDate(date) }">
            <span class="text">{{ date.getDate() }}</span>
            <div v-if="getPrepared(date)?.total" class="chart-ring" :style="getPrepared(date).chartStyle">
              <div class="chart-inner"></div>
            </div>
            <el-tooltip
              v-if="getPrepared(date)?.total"
              class="box-item"
              effect="dark"
              placement="top"
              :disabled="disabledDate(date)"
            >
              <template #content>
                <div class="tooltip-content">
                  <p>日期: {{ formatDisplayDate(date) }}</p>
                  <p>总计: {{ getPrepared(date).total }} 次</p>
                  <hr />
                  <p><span class="dot hail"></span> 冰雹: {{ getRaw(date)?.hail || 0 }} ({{ getPercentage(date, 'hail') }}%)</p>
                  <p><span class="dot thunderstorm"></span> 雷暴: {{ getRaw(date)?.thunderstorm || 0 }} ({{ getPercentage(date, 'thunderstorm') }}%)</p>
                  <p><span class="dot tornado"></span> 龙卷: {{ getRaw(date)?.tornado || 0 }} ({{ getPercentage(date, 'tornado') }}%)</p>
                </div>
              </template>
              <div class="overlay-trigger"></div>
            </el-tooltip>
          </div>
        </template>
      </el-date-picker>
    </el-card>
  </div>
</template>

<script setup>
import { ref, watch, nextTick, onMounted } from 'vue'

// Props & Emits
const props = defineProps({
  modelValue: {
    type: String,
    default: ''
  },
  fetchMonthData: {
    type: Function,
    default: async () => ({})
  }
})

const emit = defineEmits(['update:modelValue'])

// Date Utils
const pad = (value) => String(value).padStart(2, '0')
const formatDate = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
const formatMonth = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}`

const parseDate = (value) => {
  if (!value) return new Date()
  if (value instanceof Date) return value
  if (typeof value === 'string') {
    const parts = value.split('-').map(Number)
    if (parts.length >= 3 && parts[0] && parts[1] && parts[2]) {
      return new Date(parts[0], parts[1] - 1, parts[2])
    }
    const parsed = new Date(value)
    return Number.isNaN(parsed.getTime()) ? new Date() : parsed
  }
  const parsed = new Date(value)
  return Number.isNaN(parsed.getTime()) ? new Date() : parsed
}

const addMonths = (date, offset) => new Date(date.getFullYear(), date.getMonth() + offset, 1)
const getMonthRange = (date) => {
  const year = date.getFullYear()
  const month = date.getMonth()
  const start = new Date(year, month, 1)
  const end = new Date(year, month + 1, 0)
  return {
    start: formatDate(start),
    end: formatDate(end)
  }
}

// State
const currentDate = ref(props.modelValue || formatDate(new Date()))
const isVisible = ref(false)
const isMounted = ref(false)
const cacheLimit = 9
const debounceMs = 250
const preloadMode = 'adjacent'
const disableFuture = true

// Watches
watch(
  () => props.modelValue,
  (val) => {
    if (val && val !== currentDate.value) {
      currentDate.value = val
    }
  }
)
watch(currentDate, (val) => emit('update:modelValue', val))

// Data Store
const weatherData = ref({})
const preparedData = ref({})

// Cache Control
const loadedMonths = new Set()
const loadingMonths = new Set()
const monthQueue = []

// Chart Config
const colors = {
  hail: '#56CCF2',
  thunderstorm: '#F2C94C',
  tornado: '#EB5757'
}

const types = ['hail', 'thunderstorm', 'tornado']

// Data Prepare
const buildPreparedEntry = (data) => {
  const total = (data?.hail || 0) + (data?.thunderstorm || 0) + (data?.tornado || 0)
  const percentages = {
    hail: total ? Math.round(((data?.hail || 0) / total) * 100) : 0,
    thunderstorm: total ? Math.round(((data?.thunderstorm || 0) / total) * 100) : 0,
    tornado: total ? Math.round(((data?.tornado || 0) / total) * 100) : 0
  }
  if (!total) {
    return {
      total: 0,
      percentages,
      chartStyle: {}
    }
  }
  let currentAngle = 0
  const gradients = []
  types.forEach((type) => {
    const count = data?.[type] || 0
    if (count > 0) {
      const angle = (count / total) * 360
      const endAngle = currentAngle + angle
      gradients.push(`${colors[type]} ${currentAngle}deg ${endAngle}deg`)
      currentAngle = endAngle
    }
  })
  return {
    total,
    percentages,
    chartStyle: gradients.length ? { background: `conic-gradient(${gradients.join(', ')})` } : {}
  }
}

// Data Merge
const mergeWeatherData = (newData) => {
  const nextWeather = { ...weatherData.value }
  const nextPrepared = { ...preparedData.value }
  Object.entries(newData || {}).forEach(([dateStr, payload]) => {
    const merged = { ...(nextWeather[dateStr] || {}), ...(payload || {}) }
    nextWeather[dateStr] = merged
    nextPrepared[dateStr] = buildPreparedEntry(merged)
  })
  weatherData.value = nextWeather
  preparedData.value = nextPrepared
}

// Cache Cleanup
const removeMonthData = (monthKey) => {
  const nextWeather = {}
  const nextPrepared = {}
  Object.keys(weatherData.value).forEach((dateStr) => {
    if (!dateStr.startsWith(monthKey)) {
      nextWeather[dateStr] = weatherData.value[dateStr]
      if (preparedData.value[dateStr]) {
        nextPrepared[dateStr] = preparedData.value[dateStr]
      }
    }
  })
  weatherData.value = nextWeather
  preparedData.value = nextPrepared
}

const ensureCacheLimit = () => {
  const limit = Math.max(1, cacheLimit)
  while (monthQueue.length > limit) {
    const oldest = monthQueue.shift()
    if (oldest) {
      loadedMonths.delete(oldest)
      removeMonthData(oldest)
    }
  }
}

// Loaders
const loadMonth = async (date) => {
  const monthKey = formatMonth(date)
  if (loadedMonths.has(monthKey) || loadingMonths.has(monthKey)) return
  loadingMonths.add(monthKey)
  const { start, end } = getMonthRange(date)
  let data = {}
  try {
    const result = await props.fetchMonthData({ start, end, month: monthKey })
    if (result && typeof result === 'object') {
      data = result
    }
  } catch (error) {
    data = {}
  }
  loadingMonths.delete(monthKey)
  if (!loadedMonths.has(monthKey)) {
    loadedMonths.add(monthKey)
    monthQueue.push(monthKey)
  }
  mergeWeatherData(data)
  ensureCacheLimit()
}

const loadWithPreload = (date) => {
  const current = new Date(date.getFullYear(), date.getMonth(), 1)
  if (preloadMode === 'none') {
    loadMonth(current)
    return
  }
  if (preloadMode === 'next') {
    loadMonth(current)
    loadMonth(addMonths(current, 1))
    return
  }
  loadMonth(addMonths(current, -1))
  loadMonth(current)
  loadMonth(addMonths(current, 1))
}

// UI Events
const handleVisibleChange = async (val) => {
  if (val) {
    await nextTick()
    setTimeout(() => {
      isVisible.value = true
    }, 50)
    const baseDate = parseDate(currentDate.value)
    loadWithPreload(baseDate)
    return
  }
  isVisible.value = false
}

let panelTimer = null
const handlePanelChange = (date, mode) => {
  if (mode !== 'month') return
  const targetDate = parseDate(date)
  if (panelTimer) {
    clearTimeout(panelTimer)
  }
  panelTimer = setTimeout(() => {
    loadWithPreload(targetDate)
  }, debounceMs)
}

// UI Helpers
const disabledDate = (time) => {
  if (!disableFuture) return false
  return time.getTime() > Date.now()
}

const getPrepared = (date) => {
  const dateStr = formatDate(date)
  return preparedData.value[dateStr]
}

const getRaw = (date) => {
  const dateStr = formatDate(date)
  return weatherData.value[dateStr]
}

const getPercentage = (date, type) => {
  const prepared = getPrepared(date)
  return prepared?.percentages?.[type] || 0
}

const formatDisplayDate = (date) => formatDate(date)

onMounted(() => {
  isMounted.value = true
})
</script>

<style scoped>
.calendar-container {
  padding: 20px;
  display: flex;
  justify-content: center;
}

.calendar-card {
  width: 100%;
  max-width: 800px;
}

.legend-teleported {
  display: flex;
  justify-content: center;
  gap: 15px;
  font-size: 0.75rem;
  position: absolute;
  left: 0;
  right: 0;
}

.legend-item {
  display: flex;
  align-items: center;
  gap: 5px;
}

.color-dot {
  width: 10px;
  height: 10px;
  border-radius: 50%;
  display: inline-block;
}

.color-dot.hail { background-color: #56CCF2; }
.color-dot.thunderstorm { background-color: #F2C94C; }
.color-dot.tornado { background-color: #EB5757; }

.cell {
  min-height: 46px;
  min-width: 46px;
  padding: 0;
  position: relative;
  display: flex;
  justify-content: center;
  align-items: center;
}

.cell .text {
  z-index: 2;
  position: absolute;
  font-weight: bold;
  color: #606266;
  pointer-events: none;
}

.cell.current .text {
  color: #fff;
}

.cell.current:not(:has(.chart-ring))::before {
  content: '';
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  width: 34px;
  height: 34px;
  border-radius: 50%;
  background-color: var(--el-color-primary);
}

.chart-ring {
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  min-width: 46px;
  min-height: 46px;
  border-radius: 50%;
  z-index: 1;
}

.chart-inner {
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  width: 34px;
  height: 34px;
  border-radius: 50%;
  background-color: white;
}

.cell.current .chart-inner {
  background-color: var(--el-color-primary);
  opacity: 0.9;
}

:deep(.el-date-table td:has(.cell.disabled)) {
  background-color: var(--el-fill-color-light);
  cursor: not-allowed;
  border-radius: 0;
}

.cell.disabled .text {
  color: var(--el-text-color-disabled);
}

.cell.disabled .chart-ring {
  filter: grayscale(100%);
  opacity: 0.4;
}

.overlay-trigger {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  z-index: 3;
  cursor: pointer;
}

.tooltip-content p {
  margin: 4px 0;
  display: flex;
  align-items: center;
  gap: 8px;
}

.tooltip-content .dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  display: inline-block;
}

.tooltip-content .dot.hail { background-color: #56CCF2; }
.tooltip-content .dot.thunderstorm { background-color: #F2C94C; }
.tooltip-content .dot.tornado { background-color: #EB5757; }

:deep(.el-date-table td) {
  padding: 5px;
}

:deep(.el-date-table td .el-date-table-cell) {
  height: 70px;
  padding: 0;
}

:deep(.el-picker-panel__content) {
  width: 500px !important;
}

:deep(.el-date-picker) {
  width: auto;
}

:global(.custom-calendar-popper .el-date-picker__header) {
  padding-bottom: 10px;
  position: relative;
}
</style>
