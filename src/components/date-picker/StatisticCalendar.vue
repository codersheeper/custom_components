<template>
  <div class="calendar-container">
    <el-card class="calendar-card">
      <template #header>
        <div class="card-header">
          <span>天气事件统计日历</span>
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
        type="date"
        placeholder="选择日期"
        format="YYYY-MM-DD"
        value-format="YYYY-MM-DD"
        class="custom-date-picker"
        popper-class="custom-calendar-popper"
        :teleported="false"
        :clearable="false"
        @visible-change="handleVisibleChange"
        :disabled-date="disabledDate"
      >
        <!-- 自定义日期单元格内容 -->
        <template #default="{ date, isCurrent, isToday }">
          <div class="cell" :class="{ current: isCurrent, today: isToday, disabled: disabledDate(date) }">
            <span class="text">{{ date.getDate() }}</span>
            <!-- 环状图：仅当有数据时显示 -->
            <div v-if="getData(date)" class="chart-ring" :style="getChartStyle(date)">
               <div class="chart-inner"></div>
            </div>
            
            <!-- Tooltip：悬停显示详细统计数据 -->
            <el-tooltip
              v-if="getData(date)"
              class="box-item"
              effect="dark"
              placement="top"
              :disabled="disabledDate(date)"
            >
              <template #content>
                <div class="tooltip-content">
                  <p>日期: {{ formatDate(date) }}</p>
                  <p>总计: {{ getTotal(date) }} 次</p>
                  <hr/>
                  <p><span class="dot hail"></span> 冰雹: {{ getData(date).hail }} ({{ getPercentage(date, 'hail') }}%)</p>
                  <p><span class="dot thunderstorm"></span> 雷暴: {{ getData(date).thunderstorm }} ({{ getPercentage(date, 'thunderstorm') }}%)</p>
                  <p><span class="dot tornado"></span> 龙卷: {{ getData(date).tornado }} ({{ getPercentage(date, 'tornado') }}%)</p>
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
import { ref, computed, nextTick, onMounted } from 'vue'
import dayjs from 'dayjs'

const props = defineProps({
  /**
   * 天气数据对象
   * 格式示例:
   * {
   *   "2023-10-01": { hail: 5, thunderstorm: 3, tornado: 2 },
   *   "2023-10-02": { hail: 0, thunderstorm: 1, tornado: 0 }
   * }
   */
  weatherData: {
    type: Object,
    default: () => ({})
  }
})

const currentDate = ref(dayjs().format('YYYY-MM-DD'))
const isVisible = ref(false)
const isMounted = ref(false)

// 确保组件挂载后才允许 Teleport
onMounted(() => {
  isMounted.value = true
})

// 处理日期选择器显示/隐藏逻辑
const handleVisibleChange = async (val) => {
  if (val) {
    // 延迟以确保 DOM 已渲染，Teleport 目标存在
    await nextTick()
    setTimeout(() => {
      isVisible.value = true
    }, 50)
  } else {
    isVisible.value = false
  }
}

// 禁用当前日期之后的日期
const disabledDate = (time) => {
  return time.getTime() > Date.now()
}

// 颜色配置
const colors = {
  hail: '#56CCF2',        // 冰雹 - 浅蓝
  thunderstorm: '#F2C94C', // 雷暴 - 黄色
  tornado: '#EB5757'       // 龙卷 - 红色
}

// 获取指定日期的数据
const getData = (date) => {
  const dateStr = dayjs(date).format('YYYY-MM-DD')
  return props.weatherData[dateStr]
}

// 计算当天总事件数
const getTotal = (date) => {
  const data = getData(date)
  if (!data) return 0
  return (data.hail || 0) + (data.thunderstorm || 0) + (data.tornado || 0)
}

// 计算某类事件占比（百分比）
const getPercentage = (date, type) => {
  const data = getData(date)
  const total = getTotal(date)
  if (total === 0) return 0
  return Math.round(((data[type] || 0) / total) * 100)
}

const formatDate = (date) => dayjs(date).format('YYYY-MM-DD')

const getChartStyle = (date) => {
  const data = getData(date)
  if (!data) return {}

  const total = getTotal(date)
  if (total === 0) return {}

  let currentAngle = 0
  const gradients = []

  // 绘制顺序: hail -> thunderstorm -> tornado
  const types = ['hail', 'thunderstorm', 'tornado']
  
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

/* 图例颜色定义 */
.color-dot.hail { background-color: #56CCF2; }
.color-dot.thunderstorm { background-color: #F2C94C; }
.color-dot.tornado { background-color: #EB5757; }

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

/* 环状图容器（外圆） */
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

/* 环状图遮罩（内圆，形成环） */
.chart-inner {
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  width: 34px; /* 控制环的粗细 */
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
.tooltip-content .dot.hail { background-color: #56CCF2; }
.tooltip-content .dot.thunderstorm { background-color: #F2C94C; }
.tooltip-content .dot.tornado { background-color: #EB5757; }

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
  /* flex-wrap: wrap; */ 
  padding-bottom: 10px;
  position: relative;
}
</style>
