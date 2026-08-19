<template>
  <div class="timeline-picker">
    <div class="timeline-picker__main">
      <div
        v-if="showPlayback || showControls"
        class="timeline-picker__playback"
      >
        <div v-if="showControls" class="timeline-picker__date-row">
          <div class="timeline-picker__date-wrap">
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
          <div ref="expandRef" class="timeline-picker__expand">
            <el-icon
              class="timeline-picker__expand-icon"
              @click.stop="toggleExpandPopup"
            >
              <Expand v-if="expandPopupVisible" />
              <Fold v-else />
            </el-icon>
            <ul v-show="expandPopupVisible" class="timeline-picker__expand-popup">
              <li>
                <el-checkbox v-model="rangeEnabled" size="small">
                  范围选择
                </el-checkbox>
              </li>
              <li
                class="timeline-picker__expand-item timeline-picker__expand-item--speed"
                @mouseenter="showSpeedSubmenu"
                @mouseleave="hideSpeedSubmenu"
              >
                <span class="timeline-picker__speed-label">播放速度</span>
                <span class="timeline-picker__speed-value">{{ playSpeed }}x</span>
                <div
                  v-show="speedSubmenuVisible"
                  class="timeline-picker__speed-submenu-wrap"
                  @mouseenter="showSpeedSubmenu"
                  @mouseleave="hideSpeedSubmenu"
                >
                  <ul class="timeline-picker__speed-submenu">
                    <li
                      v-for="speed in PLAY_SPEED_OPTIONS"
                      :key="speed"
                      class="timeline-picker__speed-option"
                      :class="{ 'is-active': playSpeed === speed }"
                      @click.stop="selectPlaySpeed(speed)"
                    >
                      {{ speed }}x
                    </li>
                  </ul>
                </div>
              </li>
            </ul>
          </div>
          <el-switch v-model="displaySwitch" size="small" />
        </div>
        <div v-if="showPlayback" class="timeline-picker__media-group">
          <button
            type="button"
            class="timeline-picker__media-btn"
            title="前一天"
            @click="changeDay(-1)"
          >
            <el-icon><DArrowLeft /></el-icon>
          </button>
          <button
            type="button"
            class="timeline-picker__media-btn"
            title="上一个有效节点"
            :disabled="!hasNodes"
            @click="stepNode(-1)"
          >
            <el-icon><CaretLeft /></el-icon>
          </button>
          <button
            type="button"
            class="timeline-picker__media-btn timeline-picker__media-btn--play"
            :title="isPlaying ? '暂停' : '播放'"
            :disabled="!hasNodes"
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
            :disabled="!hasNodes"
            @click="stepNode(1)"
          >
            <el-icon><CaretRight /></el-icon>
          </button>
          <button
            type="button"
            class="timeline-picker__media-btn"
            title="后一天"
            :disabled="!canSelectNextDay"
            @click="changeDay(1)"
          >
            <el-icon><DArrowRight /></el-icon>
          </button>
        </div>
      </div>

      <div class="timeline-picker__viewport">
        <TimelineViewport
          :current-minute="currentMinute ?? 0"
          :nodes="currentDateNodes"
          :range-enabled="rangeEnabled && hasNodes"
          :auto-follow="isPlaying"
          @seek="setCurrentMinute"
          @range-change="handleRangeChange"
        />
      </div>

      <div class="timeline-picker__current" :class="{ 'is-empty': !hasNodes }">
        <span class="timeline-picker__current-time">{{ currentTimeStr }}</span>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, watch, onMounted, onUnmounted } from 'vue'
import dayjs from 'dayjs'
import {
  CaretLeft,
  CaretRight,
  DArrowLeft,
  DArrowRight,
  VideoPlay,
  VideoPause,
  Expand,
  Fold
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
  /** 是否显示左侧日期与控制栏 */
  showControls: {
    type: Boolean,
    default: true
  },
  /** 是否启用键盘左右键快捷键 */
  keyboardEnabled: {
    type: Boolean,
    default: true
  },
  /** 有效时间戳，格式 { "unix秒": ["HI", ...] }，空数组表示无强对流天气 */
  timestamps: {
    type: Object,
    default: () => ({})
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

/** 播放定时器间隔（毫秒），实际间隔 = 值 / playSpeed */
const PLAY_INTERVAL_MS = 200
/** 可选播放倍速 */
const PLAY_SPEED_OPTIONS = [1, 2, 4, 8]

const currentDate = ref(props.modelValue)
/** 当前节点在 currentDateNodes 中的索引 */
const currentNodeIndex = ref(0)
/** 按天切换后的游标落点：first 首个节点 / last 末个节点 */
let pendingDayJump = null

/** 是否正在播放 */
const isPlaying = ref(false)
/** 播放定时器 */
let playTimer = null

/** 是否启用范围选择 */
const rangeEnabled = ref(false)
/** 范围起始分钟 */
const rangeStart = ref(null)
/** 范围结束分钟 */
const rangeEnd = ref(null)
/** 占位开关，暂无业务逻辑 */
const displaySwitch = ref(false)
/** 展开菜单容器 ref，用于点击外部关闭 */
const expandRef = ref(null)
/** 展开菜单是否可见 */
const expandPopupVisible = ref(false)
/** 当前播放倍速 */
const playSpeed = ref(1)
/** 播放速度子菜单是否可见 */
const speedSubmenuVisible = ref(false)
/** 子菜单延迟关闭定时器 */
let speedSubmenuTimer = null

/** 切换展开菜单 */
const toggleExpandPopup = () => {
  expandPopupVisible.value = !expandPopupVisible.value
}

/** 显示播放速度子菜单 */
const showSpeedSubmenu = () => {
  if (speedSubmenuTimer) {
    clearTimeout(speedSubmenuTimer)
    speedSubmenuTimer = null
  }
  speedSubmenuVisible.value = true
}

/** 延迟关闭播放速度子菜单 */
const hideSpeedSubmenu = () => {
  speedSubmenuTimer = setTimeout(() => {
    speedSubmenuVisible.value = false
    speedSubmenuTimer = null
  }, 150)
}

/** 选择播放倍速 */
const selectPlaySpeed = (speed) => {
  playSpeed.value = speed
  if (isPlaying.value) {
    restartPlayTimer()
  }
}

/** 点击外部关闭展开菜单 */
const handleDocumentClick = (e) => {
  if (!expandPopupVisible.value) return
  if (expandRef.value && !expandRef.value.contains(e.target)) {
    expandPopupVisible.value = false
  }
}

/** 解析 time 为分钟数（0-1439），无效时返回 null */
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

/** 分钟数格式化为 HH:mm:ss，无效时返回占位符 */
function formatMinuteToTime(minute) {
  if (minute === null || minute === undefined) return '--:--:--'
  const h = Math.floor(minute / 60)
  const m = minute % 60
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00`
}

/** 是否传入了 timestamps */
const hasTimestampData = computed(() => Object.keys(props.timestamps).length > 0)

/** 按日期分组的节点：{ 'YYYY-MM-DD': [{ ts, minute, weather }] } */
const timestampsByDate = computed(() => {
  const map = {}

  for (const [tsKey, weather] of Object.entries(props.timestamps)) {
    const ts = Number(tsKey)
    const d = dayjs.unix(ts)
    const dateKey = d.format('YYYY-MM-DD')
    const minute = d.hour() * 60 + d.minute()
    if (!map[dateKey]) map[dateKey] = []
    map[dateKey].push({
      ts,
      minute,
      weather: Array.isArray(weather) ? weather : []
    })
  }

  for (const dateKey of Object.keys(map)) {
    map[dateKey].sort((a, b) => a.minute - b.minute)
  }
  return map
})

/** 当前日期的有效节点 */
const currentDateNodes = computed(
  () => timestampsByDate.value[currentDate.value] || []
)

/** 当前日期是否有有效节点 */
const hasNodes = computed(() => currentDateNodes.value.length > 0)

/** 范围内有效节点在 currentDateNodes 中的索引 */
const rangeNodeIndices = computed(() => {
  if (!rangeEnabled.value || rangeStart.value === null || rangeEnd.value === null) {
    return []
  }
  const start = rangeStart.value
  const end = rangeEnd.value
  const indices = []
  currentDateNodes.value.forEach((node, i) => {
    if (node.minute >= start && node.minute <= end) indices.push(i)
  })
  return indices
})

/** 范围内是否有可循环播放的节点 */
const hasRangeNodes = computed(() => rangeNodeIndices.value.length > 0)

/** 当前选中分钟（0-1439），无节点时为 null */
const currentMinute = computed(() => {
  if (!hasNodes.value) return null
  const idx = Math.min(currentNodeIndex.value, currentDateNodes.value.length - 1)
  return currentDateNodes.value[idx]?.minute ?? null
})

/** 当前选中 Unix 时间戳（秒），无节点时为 null */
const currentTimestamp = computed(() => {
  if (!hasNodes.value) return null
  const idx = Math.min(currentNodeIndex.value, currentDateNodes.value.length - 1)
  return currentDateNodes.value[idx]?.ts ?? null
})

/** 当前选中节点的强对流天气类型，无数据时为 [] */
const currentWeather = computed(() => {
  if (!hasNodes.value) return []
  const idx = Math.min(currentNodeIndex.value, currentDateNodes.value.length - 1)
  return currentDateNodes.value[idx]?.weather ?? []
})

/** 吸附到最近有效节点 */
function setCurrentMinute(minute) {
  if (!hasNodes.value) return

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
}

/** 跳到范围内第一个数据点 */
function jumpToRangeStart() {
  if (!hasRangeNodes.value) return
  currentNodeIndex.value = rangeNodeIndices.value[0]
}

/** 查找节点索引，direction：-1 向前 / 1 向后 */
function findNodeIndexByMinute(target, direction) {
  const nodes = currentDateNodes.value
  if (!nodes.length) return 0

  if (direction < 0) {
    for (let i = nodes.length - 1; i >= 0; i--) {
      if (nodes[i].minute <= target) return i
    }
    return 0
  }

  for (let i = 0; i < nodes.length; i++) {
    if (nodes[i].minute >= target) return i
  }
  return nodes.length - 1
}

/** 抛出 change 事件 */
function emitChange() {
  emit('change', {
    date: currentDate.value,
    time: hasNodes.value ? formatMinuteToTime(currentMinute.value) : null,
    minute: currentMinute.value,
    timestamp: currentTimestamp.value,
    weather: currentWeather.value
  })
}

/** 日期选择器禁用规则：仅允许今天之前的日期 */
const disabledDate = (date) => !dayjs(date).isBefore(dayjs(), 'day')

/** 后一天是否可选（不能选今天及以后） */
const canSelectNextDay = computed(() =>
  dayjs(currentDate.value).add(1, 'day').isBefore(dayjs(), 'day')
)

/** 右侧当前时间展示文本 */
const currentTimeStr = computed(() => formatMinuteToTime(currentMinute.value))

// 同步外部 v-model 日期
watch(
  () => props.modelValue,
  (val) => {
    if (val && val !== currentDate.value) {
      currentDate.value = val
    }
  }
)

// 日期变更：同步 v-model；按天切换时落到首/末节点，否则吸附到相近分钟
watch(currentDate, () => {
  emit('update:modelValue', currentDate.value)
  if (hasNodes.value) {
    if (pendingDayJump === 'last') {
      currentNodeIndex.value = currentDateNodes.value.length - 1
    } else if (pendingDayJump === 'first') {
      currentNodeIndex.value = 0
    } else {
      setCurrentMinute(currentMinute.value ?? 0)
    }
  } else {
    stopPlay()
    currentNodeIndex.value = 0
  }
  pendingDayJump = null
})

// 同步外部 v-model:time
watch(
  () => props.time,
  (val) => {
    if (!hasNodes.value) return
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
    } else {
      stopPlay()
      currentNodeIndex.value = 0
    }
  }
)

// 选中状态变更：同步 v-model:time 并触发 change
watch([currentMinute, currentDate, currentTimestamp], () => {
  emit('update:time', hasNodes.value ? formatMinuteToTime(currentMinute.value) : null)
  emitChange()
})

// 节点为空时停止播放
watch(hasNodes, (val) => {
  if (!val) stopPlay()
})

// 播放中开启范围时，从区间内第一个数据点重新开始循环
watch(rangeEnabled, (enabled) => {
  if (enabled && isPlaying.value && hasRangeNodes.value) {
    jumpToRangeStart()
  }
})

/** 转发范围变更 */
const handleRangeChange = ({ start, end }) => {
  rangeStart.value = start
  rangeEnd.value = end
  emit('update:rangeStart', start)
  emit('update:rangeEnd', end)
  emit('range-change', { start, end })
}

/** 日期选择器 change 回调 */
const handleDateChange = () => {
  emit('date-change', currentDate.value)
}

/** 步进节点，dir：-1 上一个 / 1 下一个；范围开启时在区间内循环 */
const stepNode = (dir) => {
  if (!hasNodes.value) return

  if (rangeEnabled.value && hasRangeNodes.value) {
    const indices = rangeNodeIndices.value
    let pos = indices.indexOf(currentNodeIndex.value)
    if (pos < 0) {
      currentNodeIndex.value = dir > 0 ? indices[0] : indices[indices.length - 1]
      return
    }
    pos = (pos + dir + indices.length) % indices.length
    currentNodeIndex.value = indices[pos]
    return
  }

  const target = currentMinute.value + dir * props.step
  currentNodeIndex.value = findNodeIndexByMinute(target, dir)
}

/** 按天切换日期，offset：-1 前一天落到末节点 / 1 后一天落到首节点 */
const changeDay = (offset) => {
  const next = dayjs(currentDate.value).add(offset, 'day')
  if (!next.isBefore(dayjs(), 'day')) return
  pendingDayJump = offset < 0 ? 'last' : 'first'
  currentDate.value = next.format('YYYY-MM-DD')
  emit('date-change', currentDate.value)
}

/** 根据 timestamps 初始化日期与节点 */
const initFromTimestamps = () => {
  const dates = Object.keys(timestampsByDate.value).sort()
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

/** 播放单步推进；范围开启时在区间内循环，否则到达末尾返回 false */
const advancePlayStep = () => {
  if (!hasNodes.value) {
    stopPlay()
    return false
  }

  if (rangeEnabled.value && hasRangeNodes.value) {
    const indices = rangeNodeIndices.value
    const pos = indices.indexOf(currentNodeIndex.value)
    if (pos < 0) {
      currentNodeIndex.value = indices[0]
      return true
    }
    currentNodeIndex.value = indices[(pos + 1) % indices.length]
    return true
  }

  const target = currentMinute.value + props.step
  const nextIdx = findNodeIndexByMinute(target, 1)
  if (nextIdx <= currentNodeIndex.value) {
    stopPlay()
    return false
  }
  currentNodeIndex.value = nextIdx
  return true
}

/** 按当前倍速重启播放定时器 */
const restartPlayTimer = () => {
  if (playTimer) {
    clearInterval(playTimer)
    playTimer = null
  }
  playTimer = setInterval(() => {
    if (!advancePlayStep()) return
  }, PLAY_INTERVAL_MS / playSpeed.value)
}

/** 停止播放 */
const stopPlay = () => {
  if (!isPlaying.value) return
  isPlaying.value = false
  if (playTimer) {
    clearInterval(playTimer)
    playTimer = null
  }
  emit('pause')
}

/** 开始播放；范围开启时从区间内第一个数据点开始 */
const startPlay = () => {
  if (!hasNodes.value) return
  if (rangeEnabled.value) {
    if (!hasRangeNodes.value) return
    jumpToRangeStart()
  }
  isPlaying.value = true
  emit('play')
  restartPlayTimer()
}

/** 切换播放/暂停 */
const togglePlay = () => {
  if (isPlaying.value) {
    stopPlay()
  } else {
    startPlay()
  }
}

/** 键盘左右键步进 */
const handleKeyDown = (e) => {
  if (!props.keyboardEnabled || !hasNodes.value) return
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
  document.addEventListener('click', handleDocumentClick)
})

onUnmounted(() => {
  stopPlay()
  if (speedSubmenuTimer) {
    clearTimeout(speedSubmenuTimer)
    speedSubmenuTimer = null
  }
  document.removeEventListener('click', handleDocumentClick)
  window.removeEventListener('keydown', handleKeyDown)
})
</script>

<style scoped>
.timeline-picker {
  width: 100%;
  overflow: visible;
  background: #fff;
  border: 1px solid #e2e8f0;
  border-radius: 8px;
  padding: 8px 16px;
  box-shadow: 0 4px 6px -1px rgb(0 0 0 / 0.1);
  color: #303133;
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial,
    sans-serif;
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
  gap: 8px;
}

.timeline-picker__media-group {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  gap: 0;
}

.timeline-picker__playback :deep(.el-checkbox) {
  height: auto;
  margin-right: 0;
}

.timeline-picker__playback :deep(.el-checkbox__label) {
  font-size: 12px;
  padding-left: 4px;
}

.timeline-picker__media-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  padding: 0;
  margin: 0;
  border: none;
  background: transparent;
  color: #2563eb;
  font-size: 15px;
  line-height: 1;
  cursor: pointer;
  transition: opacity 0.15s;
}

.timeline-picker__media-btn:hover:not(:disabled) {
  opacity: 0.75;
}

.timeline-picker__media-btn:disabled {
  opacity: 0.35;
  cursor: not-allowed;
}

.timeline-picker__media-btn--play {
  width: 30px;
  height: 30px;
  margin: 0 1px;
  border-radius: 50%;
  background: #2563eb;
  color: #fff;
  font-size: 17px;
  box-shadow: 0 2px 6px rgb(37 99 235 / 0.3);
}

.timeline-picker__media-btn--play:hover:not(:disabled) {
  opacity: 0.9;
  background: #1d4ed8;
}

.timeline-picker__date-row {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  gap: 8px;
  margin-right: 2px;
}

.timeline-picker__expand {
  position: relative;
  flex-shrink: 0;
  display: flex;
  align-items: center;
}

.timeline-picker__expand-icon {
  font-size: 16px;
  color: #2563eb;
  cursor: pointer;
}

.timeline-picker__expand-popup {
  position: absolute;
  bottom: 100%;
  left: -30px;
  z-index: 30;
  margin: 0;
  padding: 0 0 8px;
  min-width: 60px;
  list-style: none;
  background: transparent;
  border: none;
}

.timeline-picker__expand-popup > li {
  display: flex;
  align-items: center;
  min-height: 28px;
  padding: 0 12px;
  background: #fff;
  border-left: 1px solid #e2e8f0;
  border-right: 1px solid #e2e8f0;
}

.timeline-picker__expand-popup > li:first-child {
  padding-top: 6px;
  border-top: 1px solid #e2e8f0;
  border-radius: 6px 6px 0 0;
  box-shadow: 0 -8px 16px rgb(15 23 42 / 0.12);
}

.timeline-picker__expand-popup > li:last-child {
  padding-bottom: 6px;
  border-bottom: 1px solid #e2e8f0;
  border-radius: 0 0 6px 6px;
}

.timeline-picker__expand-item--speed {
  position: relative;
  justify-content: space-between;
  gap: 8px;
  cursor: default;
  white-space: nowrap;
}

.timeline-picker__speed-label,
.timeline-picker__speed-value {
  font-size: 12px;
  color: #303133;
}

.timeline-picker__speed-value {
  color: #2563eb;
  font-weight: 600;
}

.timeline-picker__speed-submenu-wrap {
  position: absolute;
  top: 0;
  left: 100%;
  padding-left: 4px;
}

.timeline-picker__speed-submenu {
  margin: 0;
  padding: 4px 0;
  min-width: 56px;
  list-style: none;
  background: #fff;
  border: 1px solid #e2e8f0;
  border-radius: 6px;
  box-shadow: 0 8px 16px rgb(15 23 42 / 0.12);
}

.timeline-picker__speed-option {
  min-height: 28px;
  padding: 0 12px;
  font-size: 12px;
  line-height: 28px;
  color: #303133;
  cursor: pointer;
  background: #fff;
  border: none;
}

.timeline-picker__speed-option:hover {
  background: #f1f5f9;
}

.timeline-picker__speed-option.is-active {
  color: #2563eb;
  font-weight: 600;
}

.timeline-picker__expand-popup :deep(.el-checkbox) {
  height: auto;
  margin-right: 0;
}

.timeline-picker__expand-popup :deep(.el-checkbox__label) {
  font-size: 12px;
  padding-left: 6px;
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
  padding-top: 0;
  padding-bottom: 0;
  padding-left: 6px;
  padding-right: 4px;
  min-height: 24px;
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
  margin-left: 14px;
  height: 24px;
  padding: 0 8px;
  background: #fff;
  border: 1px solid #e2e8f0;
  border-radius: 999px;
}

.timeline-picker__current.is-empty .timeline-picker__current-time {
  color: #94a3b8;
  font-weight: 500;
}

.timeline-picker__current-time {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 12px;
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
