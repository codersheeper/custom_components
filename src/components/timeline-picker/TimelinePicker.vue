<template>
  <div class="timeline-picker">
    <div class="timeline-picker__main">
      <div class="timeline-picker__playback">
        <div class="timeline-picker__date-row">
          <div class="timeline-picker__date-wrap">
            <el-date-picker
              v-model="currentDate"
              type="date"
              placeholder="选择日期"
              format="YYYY-MM-DD"
              value-format="YYYY-MM-DD"
              size="small"
              :disabled-date="disabledDate"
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
        <div class="timeline-picker__media-group">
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
            title="上一个节点"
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
            title="下一个节点"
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
          ref="viewportRef"
          :nodes="currentDateNodes"
          :range-enabled="rangeEnabled && hasNodes"
          :auto-follow="isPlaying"
          :step="step"
          @time-change="handleViewportChange"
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
import { ref, computed, watch, onMounted, onUnmounted, nextTick } from 'vue'
import moment from 'moment'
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
  /** 时间步进粒度（分钟），用于节点切换与播放 */
  step: {
    type: Number,
    default: 1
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
  'date-change',
  'time-change',
  'range-change',
  'play',
  'pause'
])

/** 播放定时器间隔（毫秒），实际间隔 = 值 / playSpeed */
const PLAY_INTERVAL_MS = 200
/** 可选播放倍速 */
const PLAY_SPEED_OPTIONS = [1, 2, 4, 8]

/** 当前选中日期 YYYY-MM-DD，默认今天 */
const currentDate = ref(moment().format('YYYY-MM-DD'))
/** 时间轴视图 ref，用于调用节点吸附 / 步进 / 播放推进 */
const viewportRef = ref(null)
/** 按天切换后的游标落点：first 首个节点 / last 末个节点 */
let _tmpCursorTag = null
/** 时间轴当前选中状态（由 TimelineViewport time-change 回传） */
const selection = ref({
  minute: null,
  timestamp: null,
  weather: [],
  time: null
})

/** 播放定时器 */
let playTimer = null
/** 是否正在播放 */
const isPlaying = ref(false)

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

/** 将 Unix 秒格式化为 HH:mm:ss，无效时返回占位符 */
function formatTimestampToTime(ts) {
  if (ts === null || ts === undefined) return '--:--:--'
  return moment.unix(ts).format('HH:mm:ss')
}

/** 是否传入了 timestamps */
const hasTimestampData = computed(() => Object.keys(props.timestamps).length > 0)

/** 按日期分组的节点：{ 'YYYY-MM-DD': [{ ts, minute, weather }] } */
const timestampsByDate = computed(() => {
  const map = {}

  for (const [tsKey, weather] of Object.entries(props.timestamps)) {
    const ts = Number(tsKey)
    const d = moment.unix(ts)
    const dateKey = d.format('YYYY-MM-DD')
    const minute = d.hour() * 60 + d.minute() + d.second() / 60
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

/** 右侧当前时间展示文本 */
const currentTimeStr = computed(() =>
  selection.value.time ?? formatTimestampToTime(selection.value.timestamp)
)

/** 接收 Viewport 选中变化，同步内部展示并对外转发 time-change */
const handleViewportChange = (payload) => {
  selection.value = payload
  emit('time-change', {
    date: currentDate.value,
    time: payload.time,
    minute: payload.minute,
    timestamp: payload.timestamp,
    weather: payload.weather
  })
}

/** 日期选择器禁用规则：仅允许今天之前的日期 */
const disabledDate = (date) => !moment(date).isBefore(moment(), 'day')

/** 后一天是否可选（不能选今天及以后） */
const canSelectNextDay = computed(() =>
  moment(currentDate.value).add(1, 'day').isBefore(moment(), 'day')
)

// 日期变更：抛出 date-change；按天切换时落到首/末节点，否则吸附到相近分钟
watch(currentDate, () => {
  emit('date-change', currentDate.value)
  const keepMinute = selection.value.minute ?? 0
  nextTick(() => {
    if (!hasNodes.value) {
      stopPlay()
      viewportRef.value?.jumpToFirst()
      return
    }
    if (_tmpCursorTag === 'last') {
      viewportRef.value?.jumpToLast()
    } else if (_tmpCursorTag === 'first') {
      viewportRef.value?.jumpToFirst()
    } else {
      viewportRef.value?.setCurrentMinute(keepMinute)
    }
    _tmpCursorTag = null
  })
})

watch(
  () => props.timestamps,
  () => {
    if (hasTimestampData.value) {
      initFromTimestamps()
    } else {
      stopPlay()
      viewportRef.value?.jumpToFirst()
    }
  }
)

// 节点为空时停止播放
watch(hasNodes, (val) => {
  if (!val) stopPlay()
})

// 播放中开启范围时，从区间内第一个数据点重新开始循环
watch(rangeEnabled, (enabled) => {
  if (enabled && isPlaying.value) {
    viewportRef.value?.jumpToRangeStart()
  }
})

/** 转发范围变更，触发 range-change 并返回新旧范围 */
const handleRangeChange = ({ start, end }) => {
  const old = {
    start: rangeStart.value,
    end: rangeEnd.value
  }
  const next = { start, end }

  if (old.start === next.start && old.end === next.end) return

  rangeStart.value = start
  rangeEnd.value = end
  emit('range-change', { old, new: next })
}

/** 步进节点，dir：-1 上一个 / 1 下一个 */
const stepNode = (dir) => {
  viewportRef.value?.stepNode(dir)
}

/** 按天切换日期，offset：-1 前一天落到末节点 / 1 后一天落到首节点 */
const changeDay = (offset) => {
  const next = moment(currentDate.value).add(offset, 'day')
  if (!next.isBefore(moment(), 'day')) return
  _tmpCursorTag = offset < 0 ? 'last' : 'first'
  currentDate.value = next.format('YYYY-MM-DD')
}

/** 根据 timestamps 初始化：优先当天，否则落到有数据的最早日期，再跳到首节点 */
const initFromTimestamps = () => {
  const dates = Object.keys(timestampsByDate.value).sort()
  if (!dates.length) {
    viewportRef.value?.jumpToFirst()
    return
  }

  if (!dates.includes(currentDate.value)) {
    currentDate.value = dates[0]
  }

  nextTick(() => {
    viewportRef.value?.jumpToFirst()
  })
}

/** 按当前倍速重启播放定时器 */
const restartPlayTimer = () => {
  if (playTimer) {
    clearInterval(playTimer)
    playTimer = null
  }
  playTimer = setInterval(() => {
    if (!viewportRef.value?.advancePlayStep()) stopPlay()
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
  if (rangeEnabled.value && !viewportRef.value?.jumpToRangeStart()) return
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
