<template>
  <div class="timeline-picker">
    <!-- 时间轴视口 -->
    <div class="timeline-picker__viewport">
      <div
        ref="timelineContainer"
        class="timeline-picker__canvas-wrap"
        @mousedown="onMouseDown"
        @mousemove="onMouseMove"
        @mouseup="onMouseUp"
        @mouseleave="onMouseUp"
        @wheel.prevent="onWheel"
      >
        <canvas ref="timelineCanvas" class="timeline-picker__canvas" />

        <div
          v-if="rangeEnabled && rangeStart !== null && rangeEnd !== null"
          class="timeline-picker__range"
          :style="rangeStyle"
        >
          <div
            class="timeline-picker__range-handle timeline-picker__range-handle--left"
            @mousedown.stop="startDragRangeHandle('left')"
          >
            <el-icon><Rank /></el-icon>
          </div>
          <div
            class="timeline-picker__range-handle timeline-picker__range-handle--right"
            @mousedown.stop="startDragRangeHandle('right')"
          >
            <el-icon><Rank /></el-icon>
          </div>
        </div>

        <div
          class="timeline-picker__cursor"
          :style="{ left: cursorLeftPercent + '%' }"
        >
          <div class="timeline-picker__cursor-tick timeline-picker__cursor-tick--top" />
          <div class="timeline-picker__cursor-line" />
          <div class="timeline-picker__cursor-tick timeline-picker__cursor-tick--bottom" />
          <div class="timeline-picker__cursor-tooltip">{{ currentTimeStr }}</div>
        </div>
      </div>
    </div>

    <!-- 底部控制区域 -->
    <div v-if="showControls" class="timeline-picker__footer">
      <div class="timeline-picker__footer-left">
        <el-date-picker
          v-model="currentDate"
          type="date"
          placeholder="选择日期"
          format="YYYY-MM-DD"
          value-format="YYYY-MM-DD"
          size="small"
          class="timeline-picker__date"
          :disabled-date="disabledDate"
          @change="handleDateChange"
        />

        <el-button-group v-if="showPlayback" size="small">
          <el-button title="上一个有效节点" @click="stepNode(-1)">
            <el-icon><DArrowLeft /></el-icon>
          </el-button>
          <el-button
            :type="isPlaying ? 'danger' : 'success'"
            :title="isPlaying ? '暂停' : '播放序列'"
            @click="togglePlay"
          >
            <el-icon>
              <VideoPause v-if="isPlaying" />
              <VideoPlay v-else />
            </el-icon>
            <span class="timeline-picker__play-label">{{ isPlaying ? '暂停' : '播放' }}</span>
          </el-button>
          <el-button title="下一个有效节点" @click="stepNode(1)">
            <el-icon><DArrowRight /></el-icon>
          </el-button>
        </el-button-group>

        <el-select
          v-if="showPlayback"
          v-model="playSpeed"
          size="small"
          class="timeline-picker__speed-select"
          placeholder="倍速"
          @change="updatePlayTimer"
        >
          <el-option label="0.5x" :value="200" />
          <el-option label="1.0x" :value="100" />
          <el-option label="2.0x" :value="50" />
          <el-option label="4.0x" :value="25" />
        </el-select>

        <el-checkbox v-if="showRange" v-model="rangeEnabled" size="small">
          范围选择
        </el-checkbox>
      </div>

      <div class="timeline-picker__current">
        <span class="timeline-picker__current-time">{{ currentTimeStr }}</span>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, watch, onMounted, onUnmounted, nextTick } from 'vue'
import dayjs from 'dayjs'
import {
  DArrowLeft,
  DArrowRight,
  VideoPlay,
  VideoPause,
  Rank
} from '@element-plus/icons-vue'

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
  /** 范围起始分钟（0-1439） */
  rangeStart: {
    type: Number,
    default: 480
  },
  /** 范围结束分钟（0-1439） */
  rangeEnd: {
    type: Number,
    default: 720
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

const ZOOM_SPAN_MAP = {
  1: 1440,
  2: 720,
  3: 360,
  4: 180,
  5: 60,
  6: 30,
  7: 10,
  8: 1
}

const timelineCanvas = ref(null)
const timelineContainer = ref(null)

const currentDate = ref(props.modelValue)
const currentNodeIndex = ref(0)
const freeMinute = ref(parseTimeInput(props.time) ?? 634)
const zoomLevel = ref(1)
const viewSpanMinutes = ref(1440)
const viewStartMinute = ref(0)

const isPlaying = ref(false)
const playSpeed = ref(100)
let playTimer = null

const rangeEnabled = ref(false)
const rangeStart = ref(props.rangeStart)
const rangeEnd = ref(props.rangeEnd)
let draggingRangeHandle = null

const isDraggingTimeline = ref(false)
let dragStartX = 0
let dragStartViewStart = 0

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

const cursorLeftPercent = computed(() => {
  if (viewSpanMinutes.value <= 0) return 0
  const pct =
    ((currentMinute.value - viewStartMinute.value) / viewSpanMinutes.value) * 100
  return Math.max(0, Math.min(100, pct))
})

const rangeStyle = computed(() => {
  if (rangeStart.value === null || rangeEnd.value === null) {
    return { display: 'none' }
  }
  const leftPct = Math.max(
    0,
    Math.min(100, ((rangeStart.value - viewStartMinute.value) / viewSpanMinutes.value) * 100)
  )
  const rightPct = Math.max(
    0,
    Math.min(100, ((rangeEnd.value - viewStartMinute.value) / viewSpanMinutes.value) * 100)
  )
  return {
    left: `${leftPct}%`,
    width: `${Math.max(0, rightPct - leftPct)}%`
  }
})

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
  drawTimeline()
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
      drawTimeline()
    }
  }
)

watch([currentMinute, currentDate, currentTimestamp], () => {
  emit('update:time', formatMinuteToTime(currentMinute.value))
  emitChange()
})

watch(
  () => [props.rangeStart, props.rangeEnd],
  ([start, end]) => {
    rangeStart.value = start
    rangeEnd.value = end
  }
)

watch([rangeStart, rangeEnd], ([start, end]) => {
  emit('update:rangeStart', start)
  emit('update:rangeEnd', end)
  emit('range-change', { start, end })
})

const handleZoomChange = (val) => {
  const newSpan = ZOOM_SPAN_MAP[val] || 1440
  const center = currentMinute.value
  viewSpanMinutes.value = newSpan
  viewStartMinute.value = Math.max(
    0,
    Math.min(1440 - newSpan, center - newSpan / 2)
  )
  drawTimeline()
}

const drawTimeline = () => {
  const canvas = timelineCanvas.value
  if (!canvas) return

  const ctx = canvas.getContext('2d')
  const width = canvas.clientWidth
  const height = canvas.clientHeight
  const dpr = window.devicePixelRatio || 1

  canvas.width = width * dpr
  canvas.height = height * dpr
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, width, height)

  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, width, height)

  const startM = viewStartMinute.value
  const spanM = viewSpanMinutes.value

  let majorInterval = 120
  let minorInterval = 30
  if (spanM <= 120) {
    majorInterval = 15
    minorInterval = 1
  } else if (spanM <= 360) {
    majorInterval = 60
    minorInterval = 10
  } else if (spanM <= 720) {
    majorInterval = 120
    minorInterval = 30
  }

  for (let m = 0; m <= 1440; m++) {
    if (m < startM || m > startM + spanM) continue

    const x = ((m - startM) / spanM) * width
    const isMajor = m % majorInterval === 0
    const isMinor = m % minorInterval === 0

    ctx.beginPath()
    ctx.lineWidth = isMajor ? 1.5 : 1

    if (isMajor) {
      ctx.strokeStyle = '#94a3b8'
      ctx.moveTo(x, 0)
      ctx.lineTo(x, 22)
    } else if (isMinor) {
      ctx.strokeStyle = '#cbd5e1'
      ctx.moveTo(x, 0)
      ctx.lineTo(x, 14)
    } else if (spanM <= 180) {
      ctx.strokeStyle = '#e2e8f0'
      ctx.moveTo(x, 0)
      ctx.lineTo(x, 8)
    }
    ctx.stroke()

    if (isMajor) {
      const h = Math.floor(m / 60)
      const min = m % 60
      const timeStr = `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`

      ctx.fillStyle = '#64748b'
      ctx.font = '11px monospace'

      if (m === 0 && startM === 0) {
        ctx.textAlign = 'left'
        ctx.fillText(timeStr, Math.max(4, x), 36)
      } else if (m === 1440 && Math.abs(startM + spanM - 1440) < 1) {
        ctx.textAlign = 'right'
        ctx.fillText(timeStr, Math.min(width - 4, x), 36)
      } else {
        ctx.textAlign = 'center'
        ctx.fillText(timeStr, x, 36)
      }
    }
  }

  ctx.beginPath()
  ctx.strokeStyle = '#e2e8f0'
  ctx.lineWidth = 2
  ctx.moveTo(0, 42)
  ctx.lineTo(width, 42)
  ctx.stroke()

  if (hasTimestampData.value) {
    for (const node of currentDateNodes.value) {
      if (node.minute === currentMinute.value) continue
      if (node.minute < startM || node.minute > startM + spanM) continue
      const x = ((node.minute - startM) / spanM) * width
      ctx.beginPath()
      ctx.fillStyle = '#93c5fd'
      ctx.arc(x, 50, 2.5, 0, Math.PI * 2)
      ctx.fill()
    }
  }
}

const getMinuteByEventX = (offsetX, elementWidth) => {
  const ratio = offsetX / elementWidth
  const targetM = viewStartMinute.value + ratio * viewSpanMinutes.value
  return Math.max(0, Math.min(1439, Math.round(targetM)))
}

const onMouseDown = (e) => {
  const rect = e.currentTarget.getBoundingClientRect()
  const offsetX = e.clientX - rect.left

  isDraggingTimeline.value = true
  dragStartX = e.clientX
  dragStartViewStart = viewStartMinute.value

  setCurrentMinute(getMinuteByEventX(offsetX, rect.width))
  drawTimeline()
}

const onMouseMove = (e) => {
  if (draggingRangeHandle) {
    const rect = timelineContainer.value.getBoundingClientRect()
    const offsetX = e.clientX - rect.left
    const m = getMinuteByEventX(offsetX, rect.width)
    if (draggingRangeHandle === 'left') {
      if (m < rangeEnd.value) rangeStart.value = m
    } else if (m > rangeStart.value) {
      rangeEnd.value = m
    }
    return
  }

  if (!isDraggingTimeline.value) return

  const dx = e.clientX - dragStartX
  const rect = timelineContainer.value.getBoundingClientRect()
  const pxPerMinute = rect.width / viewSpanMinutes.value
  const minuteDelta = -dx / pxPerMinute

  viewStartMinute.value = Math.max(
    0,
    Math.min(1440 - viewSpanMinutes.value, dragStartViewStart + minuteDelta)
  )
  drawTimeline()
}

const onMouseUp = () => {
  isDraggingTimeline.value = false
  draggingRangeHandle = null
}

const onWheel = (e) => {
  if (e.ctrlKey) {
    zoomLevel.value =
      e.deltaY < 0
        ? Math.min(8, zoomLevel.value + 1)
        : Math.max(1, zoomLevel.value - 1)
    handleZoomChange(zoomLevel.value)
    return
  }

  const deltaM = (e.deltaY > 0 ? 30 : -30) * (viewSpanMinutes.value / 1440)
  viewStartMinute.value = Math.max(
    0,
    Math.min(1440 - viewSpanMinutes.value, viewStartMinute.value + deltaM)
  )
  drawTimeline()
}

const startDragRangeHandle = (side) => {
  draggingRangeHandle = side
}

const handleDateChange = () => {
  emit('date-change', currentDate.value)
}

const ensureNodeInView = () => {
  if (
    currentMinute.value < viewStartMinute.value ||
    currentMinute.value > viewStartMinute.value + viewSpanMinutes.value
  ) {
    viewStartMinute.value = Math.max(
      0,
      Math.min(
        1440 - viewSpanMinutes.value,
        currentMinute.value - viewSpanMinutes.value / 2
      )
    )
    drawTimeline()
  }
}

const stepNode = (dir) => {
  if (hasTimestampData.value && currentDateNodes.value.length) {
    const target = currentMinute.value + dir * props.step
    currentNodeIndex.value = findNodeIndexByMinute(target, dir)
  } else {
    setCurrentMinute(currentMinute.value + dir * props.step)
  }
  ensureNodeInView()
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

const autoFollowViewport = () => {
  if (currentMinute.value > viewStartMinute.value + viewSpanMinutes.value * 0.8) {
    viewStartMinute.value = Math.min(
      1440 - viewSpanMinutes.value,
      viewStartMinute.value + viewSpanMinutes.value * 0.2
    )
    drawTimeline()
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
    autoFollowViewport()
  }, playSpeed.value)
}

const togglePlay = () => {
  if (isPlaying.value) {
    stopPlay()
  } else {
    startPlay()
  }
}

const updatePlayTimer = () => {
  if (isPlaying.value) {
    stopPlay()
    startPlay()
  }
}

const jumpToTimeMinutes = (minutes) => {
  setCurrentMinute(minutes)
  viewStartMinute.value = Math.max(
    0,
    Math.min(
      1440 - viewSpanMinutes.value,
      currentMinute.value - viewSpanMinutes.value / 2
    )
  )
  drawTimeline()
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

onMounted(async () => {
  if (hasTimestampData.value) {
    initFromTimestamps()
  }
  await nextTick()
  drawTimeline()
  window.addEventListener('resize', drawTimeline)
  if (props.keyboardEnabled) {
    window.addEventListener('keydown', handleKeyDown)
  }
})

onUnmounted(() => {
  stopPlay()
  window.removeEventListener('resize', drawTimeline)
  window.removeEventListener('keydown', handleKeyDown)
})

defineExpose({
  jumpToTime: jumpToTimeMinutes,
  stepNode,
  togglePlay,
  startPlay,
  stopPlay,
  drawTimeline
})
</script>

<style scoped>
.timeline-picker {
  width: 100%;
  background: #fff;
  border: 1px solid #e2e8f0;
  border-radius: 12px;
  padding: 20px;
  box-shadow: 0 4px 6px -1px rgb(0 0 0 / 0.1);
  color: #303133;
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial,
    sans-serif;
}

.timeline-picker__footer {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  margin-top: 16px;
  padding-top: 16px;
  border-top: 1px solid #f1f5f9;
}

.timeline-picker__footer-left {
  display: flex;
  align-items: center;
  gap: 12px;
}

.timeline-picker__date {
  width: 100px;
}

.timeline-picker__date :deep(.el-input__wrapper) {
  padding-left: 8px;
  padding-right: 8px;
}

.timeline-picker__current {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 6px 16px;
  background: #f8fafc;
  border: 1px solid #e2e8f0;
  border-radius: 999px;
}

.timeline-picker__current-time {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 18px;
  font-weight: 700;
  color: #2563eb;
}

.timeline-picker__viewport {
  position: relative;
  margin-bottom: 8px;
  user-select: none;
}

.timeline-picker__canvas-wrap {
  position: relative;
  width: 100%;
  height: 60px;
  overflow: hidden;
  cursor: crosshair;
  background: #fff;
  border: 1px solid #e2e8f0;
  border-radius: 8px;
  box-shadow: inset 0 2px 4px rgb(0 0 0 / 0.06);
}

.timeline-picker__canvas {
  position: absolute;
  inset: 0;
  display: block;
  width: 100%;
  height: 100%;
}

.timeline-picker__range {
  position: absolute;
  top: 0;
  bottom: 0;
  background: rgb(59 130 246 / 0.15);
  border-left: 2px solid #2563eb;
  border-right: 2px solid #2563eb;
  pointer-events: none;
  transition: all 75ms;
}

.timeline-picker__range-handle {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 8px;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #fff;
  font-size: 8px;
  background: #2563eb;
  cursor: ew-resize;
  pointer-events: auto;
}

.timeline-picker__range-handle--left {
  left: 0;
}

.timeline-picker__range-handle--right {
  right: 0;
}

.timeline-picker__cursor {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 14px;
  z-index: 20;
  pointer-events: none;
  transform: translateX(-50%);
  transition: left 75ms;
}

.timeline-picker__cursor-line {
  position: absolute;
  top: 2px;
  bottom: 2px;
  left: 50%;
  width: 2px;
  transform: translateX(-50%);
  background: #2563eb;
}

.timeline-picker__cursor-tick {
  position: absolute;
  left: 50%;
  width: 14px;
  height: 2px;
  transform: translateX(-50%);
  background: #2563eb;
  border-radius: 1px;
}

.timeline-picker__cursor-tick--top {
  top: 0;
}

.timeline-picker__cursor-tick--bottom {
  bottom: 0;
}

.timeline-picker__cursor-tooltip {
  position: absolute;
  top: -28px;
  left: 50%;
  z-index: 30;
  transform: translateX(-50%);
  padding: 2px 8px;
  border-radius: 4px;
  background: #0f172a;
  color: #fff;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 11px;
  white-space: nowrap;
  box-shadow: 0 2px 4px rgb(0 0 0 / 0.15);
}

.timeline-picker__speed-select {
  width: 85px;
}

.timeline-picker__play-label {
  margin-left: 4px;
}
</style>
