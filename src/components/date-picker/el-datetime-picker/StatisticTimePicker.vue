<template>
  <Teleport to=".custom-calendar-popper .el-date-picker__header" v-if="isVisible && isMounted">
    <div class="legend-teleported">
      <div class="legend-item">
        <span class="color-dot hi"></span>
        <span>冰雹</span>
      </div>
      <div class="legend-item">
        <span class="color-dot ts"></span>
        <span>雷暴大风</span>
      </div>
      <div class="legend-item">
        <span class="color-dot ohp"></span>
        <span>强降水</span>
      </div>
    </div>
  </Teleport>

  <el-date-picker
    v-bind="$attrs"
    v-model="internalDate"
    type="datetime"
    placeholder="选择日期时间"
    format="YYYY-MM-DD HH:mm:ss"
    value-format="YYYY-MM-DD HH:mm:ss"
    class="custom-date-picker"
    :popper-class="computedPopperClass"
    :teleported="false"
    :clearable="false"
    :disabled-date="disabledDate"
    :disabled="false"
    @visible-change="handleVisibleChange"
    @update:model-value="onUpdateModelValue"
    @change="onChange"
    @panel-change="handlePanelChange" 
  >
    <!-- 自定义日期单元格内容 -->
    <template #default="cell">
      <!-- 日期视图-->
        <div class="cell" :class="{ current: cell.isCurrent, today: cell.isToday, disabled: disabledDate(cell.date) }">
          <span class="text">{{ cell.text }}</span>
          <!-- 环状图：仅当有数据时显示 -->
          <div v-if="getData(cell.date)" class="chart-ring" :style="getChartStyle(cell.date)">
            <div class="chart-inner"></div>
          </div>
          
          <!-- Tooltip：悬停显示详细统计数据 -->
          <el-tooltip
            v-if="getData(cell.date)"
            class="box-item"
            effect="dark"
            placement="top"
            :disabled="disabledDate(cell.date)"
          >
            <template #content>
              <div class="tooltip-content">
                <p>日期: {{ formatDate(cell.date) }}</p>
                <p>总计: {{ getTotal(cell.date) }} 次</p>
                <hr/>
                <p><span class="dot hi"></span> 冰雹: {{ getData(cell.date).HI }} ({{ getPercentage(cell.date, 'HI') }}%)</p>
                <p><span class="dot ts"></span> 雷暴大风: {{ getData(cell.date).TS }} ({{ getPercentage(cell.date, 'TS') }}%)</p>
                <p><span class="dot ohp"></span> 强降水: {{ getData(cell.date).OHP }} ({{ getPercentage(cell.date, 'OHP') }}%)</p>
              </div>
            </template>
            <div class="overlay-trigger"></div>
          </el-tooltip>
        </div>

    </template>
  </el-date-picker>
</template>

<script setup>
import { ref, nextTick, onMounted, computed, watch } from 'vue'
import moment from 'moment'

const props = defineProps({
  /**
   * 天气数据对象
   * 格式示例:
   * {
   *   "2023-10-01": { HI: 5, TS: 3, OHP: 2 },
   *   "2023-10-02": { HI: 0, TS: 1, OHP: 0 }
   * }
   */
  weatherData: {
    type: Object,
    default: () => ({})
  },
  modelValue: {
    type: [String, Number, Date],
    default: ''
  },
  popperClass: {
    type: String,
    default: ''
  }
})
const emit = defineEmits(['update:modelValue', 'change', 'visible-change', 'panel-change'])

const disabledDate = (time) => moment(time).isAfter(moment())

const internalDate = ref(props.modelValue)
const isVisible = ref(false)
const isMounted = ref(false)

const computedPopperClass = computed(() => {
  return `${props.popperClass} custom-calendar-popper`.trim()
})

// 处理日期选择器显示/隐藏逻辑
const handleVisibleChange = async (val) => {
  emit('visible-change', val)
  if (val) {
    await nextTick()

    requestAnimationFrame(() => {
      isVisible.value = true
    })
  } else {
    isVisible.value = false
  }
}

const handlePanelChange = (date, mode) => {

  console.log('handlePanelChange', date, mode)

  emit('panel-change', { date, mode })
}

const onUpdateModelValue = (val) => {
  internalDate.value = val
  emit('update:modelValue', val)
}

const onChange = (val) => {
  emit('change', val)
}

// 颜色配置
const colors = {
  HI: '#56CCF2',
  TS: '#F2C94C',
  OHP: '#EB5757'
}

// 获取指定日期的数据
const getData = (date) => {
  const dateStr = moment(date).format('YYYY-MM-DD')
  return props.weatherData[dateStr]
}

// 计算当天总事件数
const getTotal = (date) => {
  const data = getData(date)
  if (!data) return 0
  return (data.HI || 0) + (data.TS || 0) + (data.OHP || 0)
}

// 计算某类事件占比（百分比）
const getPercentage = (date, type) => {
  const data = getData(date)
  const total = getTotal(date)
  if (total === 0) return 0
  return Math.round(((data[type] || 0) / total) * 100)
}

const formatDate = (date) => moment(date).format('YYYY-MM-DD')

const getChartStyle = (date) => {
  const data = getData(date)
  if (!data) return {}

  const total = getTotal(date)
  if (total === 0) return {}

  let currentAngle = 0
  const gradients = []

  // 绘制顺序: hail -> thunderstorm -> tornado
  const types = ['HI', 'TS', 'OHP']
  
  types.forEach(type => {
    const count = data[type] || 0
    if (count > 0) {
      const percentage = count / total
      const angle = percentage * 360
      const endAngle = currentAngle + angle
      
      // 添加渐变色段
      gradients.push(`${colors[type]} ${currentAngle}deg ${endAngle}deg`)
      currentAngle = endAngle
    }
  })

  return {
    background: `conic-gradient(${gradients.join(', ')})`
  }
}

watch(() => props.modelValue, (val) => {
  internalDate.value = val
})

onMounted(() => {
  isMounted.value = true
})
</script>

<style scoped>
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

/* 图例颜色定义 */
.color-dot.hi { background-color: #56CCF2; }
.color-dot.ts { background-color: #F2C94C; }
.color-dot.ohp { background-color: #EB5757; }

/* 自定义日期单元格布局 */
.cell {
  min-height: 46px;
  min-width: 46px;
  padding: 0; 
  position: relative;
  display: flex;
  justify-content: center;
  align-items: center;
}

/* 日期数字样式 */
.cell .text {
  z-index: 2; /* 确保文字在最上层 */
  position: absolute;
  font-weight: bold;
  color: #606266;
  pointer-events: none; /* 允许鼠标穿透点击下层元素 */
}

/* 选中状态文字 */
.cell.current .text {
  color: #fff;
}

/* 选中状态（无数据时显示背景圆） */
.cell.current:not(:has(.chart-ring))::before { 
   content: ''; 
   position: absolute; 
   top: 50%; 
   left: 50%; 
   transform: translate(-50%, -50%); 
   width: 25px; 
   height: 25px; 
   border-radius: 50%; 
   background-color: var(--el-color-primary); 
}

/* 今天日期文字 */
.cell.today .text {
  color: #409eff;
}

/* 环状图容器（外圆） */
.chart-ring {
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  min-width: 35px;
  min-height: 35px;
  border-radius: 50%;
  z-index: 1;
}

/* 环状图遮罩（内圆，形成环） */
.chart-inner {
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  width: 25px; /* 控制环的粗细 */
  height: 25px;
  background-color: white;
  border-radius: 50%;
}

/* 选中时内圆变色，防止看不清 */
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

/* Tooltip 触发层，覆盖整个单元格 */
.overlay-trigger {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  z-index: 3;
  cursor: pointer;
}

/* Tooltip 内容样式 */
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
.tooltip-content .dot.hi { background-color: #56CCF2; }
.tooltip-content .dot.ts { background-color: #F2C94C; }
.tooltip-content .dot.ohp { background-color: #EB5757; }

/* 深度选择器：调整 Element Plus 日历表格样式 */
:deep(.el-date-table td) {
  padding: 5px;
}
:deep(.el-date-table td .el-date-table-cell) {
  height: 70px; /* 强制增加单元格高度 */
  padding: 0;
}
:deep(.el-picker-panel__content) {
  width: 500px !important; /* 加宽面板 */
}
:deep(.el-date-picker) {
  width: auto;
}

:global(.custom-calendar-popper .el-date-picker__header) {
  padding-bottom: 10px;
  position: relative;
}
</style>
