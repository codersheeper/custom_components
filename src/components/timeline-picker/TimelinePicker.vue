<template>
  <div class="timeline-picker">
    <div v-if="showControls" class="timeline-picker__toolbar">
      <el-button-group size="small">
        <el-button title="上一天" @click="changeDay(-1)">
          <el-icon><ArrowLeft /></el-icon>
        </el-button>
        <el-button title="今天" @click="goToday">今天</el-button>
        <el-button title="下一天" @click="changeDay(1)">
          <el-icon><ArrowRight /></el-icon>
        </el-button>
      </el-button-group>

      <el-checkbox v-if="showRange" v-model="rangeEnabled" size="small">
        范围选择
      </el-checkbox>
    </div>

    <div class="timeline-picker__main">
      <div v-if="showPlayback || showControls" class="timeline-picker__playback">
        <div v-if="showControls" class="timeline-picker__date-wrap">
          <el-date-picker
            v-model="currentDate"
            type="date"
            placeholder="选择日期"
            format="YYYY-MM-DD"
            value-format="YYYY-MM-DD"
            size="small"
            :disabled-date="disabledDate"
            @change="handleDateChange"
          />
        </div>
        <template v-if="showPlayback">
          <button
            type="button"
            class="timeline-picker__media-btn"
            title="跳到开始"
            @click="skipToStart"
          >
            <el-icon><DArrowLeft /></el-icon>
          </button>
          <button
            type="button"
            class="timeline-picker__media-btn"
            title="上一个有效节点"
            @click="stepNode(-1)"
          >
            <el-icon><CaretLeft /></el-icon>
          </button>
          <button
            type="button"
            class="timeline-picker__media-btn timeline-picker__media-btn--play"
            :title="isPlaying ? '暂停' : '播放'"
            @click="togglePlay"
          >
            <el-icon>
              <VideoPause v-if="isPlaying" />
              <VideoPlay v-else />
            </el-icon>
          </button>
          <button
            type="button"
            class="timeline-picker__media-btn"
            title="下一个有效节点"
            @click="stepNode(1)"
          >
            <el-icon><CaretRight /></el-icon>
          </button>
          <button
            type="button"
            class="timeline-picker__media-btn"
            title="跳到结束"
            @click="skipToEnd"
          >
            <el-icon><DArrowRight /></el-icon>
          </button>
        </template>
      </div>

      <div class="timeline-picker__viewport">
        <TimelineViewport
          :current-minute="currentMinute"
          :nodes="currentDateNodes"
          :range-enabled="rangeEnabled"
          :auto-follow="isPlaying"
          @seek="setCurrentMinute"
          @range-change="handleRangeChange"
        />
      </div>

      <div class="timeline-picker__current">
        <span class="timeline-picker__current-time">{{ currentTimeStr }}</span>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, watch, onMounted, onUnmounted } from 'vue'
import dayjs from 'dayjs'
import {
  ArrowLeft,
  ArrowRight,
  CaretLeft,
  CaretRight,
  DArrowLeft,
  DArrowRight,
  VideoPlay,
  VideoPause
} from '@element-plus/icons-vue'
import TimelineViewport from './TimelineViewport.vue'

defineOptions({ name: 'TimelinePicker' })

const props = defineProps({
  /** 当前日期，格式 YYYY-MM-DD */
  modelValue: {
    type: String,
    default: () => dayjs().format('YYYY-MM-DD')
  },
  /** 当前时间，格式 HH:mm:ss 或分钟数 0-1439 */
  time: {
    type: [String, Number],
    default: null
  },
  /** 时间步进粒度（分钟），用于节点切换与播放 */
  step: {
    type: Number,
    default: 1
  },
  /** 是否显示底部播放控制 */
  showPlayback: {
    type: Boolean,
    default: true
  },
  /** 是否显示范围选择 */
  showRange: {
    type: Boolean,
    default: true
  },
  /** 是否显示底部控制栏 */
  showControls: {
    type: Boolean,
    default: true
  },
  /** 是否启用键盘左右键微调 */
  keyboardEnabled: {
    type: Boolean,
    default: true
  },
  /** 有效时间戳列表（Unix 秒），用于节点步进与播放 */
  timestamps: {
    type: Array,
    default: () => []
  }
})

const emit = defineEmits([
  'update:modelValue',
  'update:time',
  'update:rangeStart',
  'update:rangeEnd',
  'change',
  'date-change',
  'range-change',
  'play',
  'pause'
])

const PLAY_INTERVAL_MS = 100

const currentDate = ref(props.modelValue)
const currentNodeIndex = ref(0)
const freeMinute = ref(parseTimeInput(props.time) ?? 634)

const isPlaying = ref(false)
let playTimer = null

const rangeEnabled = ref(false)

function parseTimeInput(value) {
  if (value === null || value === undefined || value === '') return null
  if (typeof value === 'number') {
    return Math.max(0, Math.min(1439, Math.round(value)))
  }
  const parts = String(value).split(':')
  if (parts.length < 2) return null
  const h = parseInt(parts[0], 10)
  const m = parseInt(parts[1], 10)
  if (Number.isNaN(h) || Number.isNaN(m)) return null
  return Math.max(0, Math.min(1439, h * 60 + m))
}

function formatMinuteToTime(minute) {
  const h = Math.floor(minute / 60)
  const m = minute % 60
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00`
}

const hasTimestampData = computed(() => props.timestamps.length > 0)

const timestampsByDate = computed(() => {
  const map = {}
  for (const ts of props.timestamps) {
    const d = dayjs.unix(ts)
    const dateKey = d.format('YYYY-MM-DD')
    const minute = d.hour() * 60 + d.minute()
    if (!map[dateKey]) map[dateKey] = []
    map[dateKey].push({ ts, minute })
  }
  for (const dateKey of Object.keys(map)) {
    map[dateKey].sort((a, b) => a.minute - b.minute)
  }
  return map
})

const availableDates = computed(() => Object.keys(timestampsByDate.value).sort())

const currentDateNodes = computed(
  () => timestampsByDate.value[currentDate.value] || []
)

const currentMinute = computed(() => {
  if (hasTimestampData.value && currentDateNodes.value.length) {
    const idx = Math.min(currentNodeIndex.value, currentDateNodes.value.length - 1)
    return currentDateNodes.value[idx]?.minute ?? 0
  }
  return freeMinute.value
})

const currentTimestamp = computed(() => {
  if (hasTimestampData.value && currentDateNodes.value.length) {
    const idx = Math.min(currentNodeIndex.value, currentDateNodes.value.length - 1)
    return currentDateNodes.value[idx]?.ts ?? null
  }
  return dayjs(currentDate.value)
    .startOf('day')
    .add(currentMinute.value, 'minute')
    .unix()
})

function setCurrentMinute(minute) {
  if (hasTimestampData.value && currentDateNodes.value.length) {
    const nodes = currentDateNodes.value
    let bestIdx = 0
    let bestDist = Infinity
    for (let i = 0; i < nodes.length; i++) {
      const dist = Math.abs(nodes[i].minute - minute)
      if (dist < bestDist) {
        bestDist = dist
        bestIdx = i
      }
    }
    currentNodeIndex.value = bestIdx
    return
  }
  freeMinute.value = Math.max(0, Math.min(1439, Math.round(minute)))
}

function findNodeIndexByMinute(target, direction = 0) {
  const nodes = currentDateNodes.value
  if (!nodes.length) return 0

  if (direction < 0) {
    for (let i = nodes.length - 1; i >= 0; i--) {
      if (nodes[i].minute <= target) return i
    }
    return 0
  }

  if (direction > 0) {
    for (let i = 0; i < nodes.length; i++) {
      if (nodes[i].minute >= target) return i
    }
    return nodes.length - 1
  }

  return nodes.findIndex((node) => node.minute === target)
}

function emitChange() {
  emit('change', {
    date: currentDate.value,
    time: formatMinuteToTime(currentMinute.value),
    minute: currentMinute.value,
    timestamp: currentTimestamp.value
  })
}

const disabledDate = (date) => {
  if (!hasTimestampData.value) return false
  const key = dayjs(date).format('YYYY-MM-DD')
  return !timestampsByDate.value[key]?.length
}

const currentTimeStr = computed(() => formatMinuteToTime(currentMinute.value))

watch(
  () => props.modelValue,
  (val) => {
    if (val && val !== currentDate.value) {
      currentDate.value = val
    }
  }
)

watch(currentDate, (val) => {
  emit('update:modelValue', val)
  if (hasTimestampData.value) {
    setCurrentMinute(currentMinute.value)
  }
})

watch(
  () => props.time,
  (val) => {
    const parsed = parseTimeInput(val)
    if (parsed !== null && parsed !== currentMinute.value) {
      setCurrentMinute(parsed)
    }
  }
)

watch(
  () => props.timestamps,
  () => {
    if (hasTimestampData.value) {
      initFromTimestamps()
    }
  }
)

watch([currentMinute, currentDate, currentTimestamp], () => {
  emit('update:time', formatMinuteToTime(currentMinute.value))
  emitChange()
})

const handleRangeChange = ({ start, end }) => {
  emit('update:rangeStart', start)
  emit('update:rangeEnd', end)
  emit('range-change', { start, end })
}

const handleDateChange = () => {
  emit('date-change', currentDate.value)
}

const changeDay = (offset) => {
  if (hasTimestampData.value && availableDates.value.length) {
    const idx = availableDates.value.indexOf(currentDate.value)
    const nextIdx = idx + offset
    if (nextIdx >= 0 && nextIdx < availableDates.value.length) {
      currentDate.value = availableDates.value[nextIdx]
      emit('date-change', currentDate.value)
    }
    return
  }

  currentDate.value = dayjs(currentDate.value).add(offset, 'day').format('YYYY-MM-DD')
  emit('date-change', currentDate.value)
}

const goToday = () => {
  const today = dayjs().format('YYYY-MM-DD')
  if (hasTimestampData.value && availableDates.value.length) {
    currentDate.value = availableDates.value.includes(today)
      ? today
      : availableDates.value[availableDates.value.length - 1]
  } else {
    currentDate.value = today
  }
  emit('date-change', currentDate.value)
}

const stepNode = (dir) => {
  if (hasTimestampData.value && currentDateNodes.value.length) {
    const target = currentMinute.value + dir * props.step
    currentNodeIndex.value = findNodeIndexByMinute(target, dir)
  } else {
    setCurrentMinute(currentMinute.value + dir * props.step)
  }
}

const skipToStart = () => {
  if (hasTimestampData.value && currentDateNodes.value.length) {
    currentNodeIndex.value = 0
  } else {
    setCurrentMinute(0)
  }
}

const skipToEnd = () => {
  if (hasTimestampData.value && currentDateNodes.value.length) {
    currentNodeIndex.value = currentDateNodes.value.length - 1
  } else {
    setCurrentMinute(1439)
  }
}

const initFromTimestamps = () => {
  const dates = availableDates.value
  if (!dates.length) return

  if (props.modelValue && dates.includes(props.modelValue)) {
    currentDate.value = props.modelValue
  } else if (!dates.includes(currentDate.value)) {
    currentDate.value = dates[0]
  }

  const parsed = parseTimeInput(props.time)
  if (parsed !== null) {
    setCurrentMinute(parsed)
  } else {
    currentNodeIndex.value = 0
  }
}

const advancePlayStep = () => {
  if (hasTimestampData.value && currentDateNodes.value.length) {
    const target = currentMinute.value + props.step
    const nextIdx = findNodeIndexByMinute(target, 1)
    if (nextIdx <= currentNodeIndex.value) {
      stopPlay()
      return false
    }
    currentNodeIndex.value = nextIdx
    return true
  }

  if (freeMinute.value < 1439) {
    setCurrentMinute(freeMinute.value + props.step)
    return true
  }

  stopPlay()
  return false
}

const stopPlay = () => {
  if (!isPlaying.value) return
  isPlaying.value = false
  if (playTimer) {
    clearInterval(playTimer)
    playTimer = null
  }
  emit('pause')
}

const startPlay = () => {
  isPlaying.value = true
  emit('play')
  playTimer = setInterval(() => {
    if (!advancePlayStep()) return
  }, PLAY_INTERVAL_MS)
}

const togglePlay = () => {
  if (isPlaying.value) {
    stopPlay()
  } else {
    startPlay()
  }
}

const jumpToTimeMinutes = (minutes) => {
  setCurrentMinute(minutes)
}

const handleKeyDown = (e) => {
  if (!props.keyboardEnabled) return
  if (e.key === 'ArrowLeft') {
    stepNode(-1)
    e.preventDefault()
  } else if (e.key === 'ArrowRight') {
    stepNode(1)
    e.preventDefault()
  }
}

onMounted(() => {
  if (hasTimestampData.value) {
    initFromTimestamps()
  }
  if (props.keyboardEnabled) {
    window.addEventListener('keydown', handleKeyDown)
  }
})

onUnmounted(() => {
  stopPlay()
  window.removeEventListener('keydown', handleKeyDown)
})

defineExpose({
  jumpToTime: jumpToTimeMinutes,
  goToday,
  changeDay,
  stepNode,
  skipToStart,
  skipToEnd,
  togglePlay,
  startPlay,
  stopPlay
})
</script>

<style scoped>
.timeline-picker {
  width: 100%;
  overflow: visible;
  background: #fff;
  border: 1px solid #e2e8f0;
  border-radius: 12px;
  padding: 20px;
  box-shadow: 0 4px 6px -1px rgb(0 0 0 / 0.1);
  color: #303133;
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial,
    sans-serif;
}

.timeline-picker__toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
  margin-bottom: 12px;
  padding-bottom: 12px;
  border-bottom: 1px solid #f1f5f9;
}

.timeline-picker__main {
  display: flex;
  align-items: center;
  gap: 16px;
  overflow: visible;
}

.timeline-picker__playback {
  display: flex;
  flex-shrink: 0;
  align-items: center;
}

.timeline-picker__media-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  padding: 0;
  border: none;
  background: transparent;
  color: #2563eb;
  font-size: 18px;
  line-height: 1;
  cursor: pointer;
  transition: opacity 0.15s;
}

.timeline-picker__media-btn:hover {
  opacity: 0.75;
}

.timeline-picker__media-btn--play {
  width: 42px;
  height: 42px;
  border-radius: 50%;
  background: #2563eb;
  color: #fff;
  font-size: 22px;
  box-shadow: 0 2px 8px rgb(37 99 235 / 0.35);
}

.timeline-picker__media-btn--play:hover {
  opacity: 0.9;
  background: #1d4ed8;
}

.timeline-picker__date-wrap {
  width: 112px;
  flex-shrink: 0;
}

.timeline-picker__date-wrap :deep(.el-date-editor) {
  width: 100% !important;
  --el-date-editor-width: 100%;
}

.timeline-picker__date-wrap :deep(.el-input__wrapper) {
  padding-left: 6px;
  padding-right: 4px;
}

.timeline-picker__date-wrap :deep(.el-input__inner) {
  font-size: 12px;
}

.timeline-picker__current {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  position: relative;
  z-index: 2;
  margin-left: 24px;
  height: 28px;
  padding: 0 10px;
  background: #fff;
  border: 1px solid #e2e8f0;
  border-radius: 999px;
}

.timeline-picker__current-time {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 13px;
  font-weight: 700;
  line-height: 1;
  color: #2563eb;
  white-space: nowrap;
}

.timeline-picker__viewport {
  flex: 1;
  min-width: 0;
}
</style>
