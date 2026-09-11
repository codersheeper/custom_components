<template>
  <div class="app-page">
    <!-- <TimelinePicker
      :timestamps="timestamps"
      @date-change="handleDateChange"
      @time-change="handleTimeChange"
      @range-change="handleRangeChange"
    /> -->
    <div class="radar-panel">
      <RadarScan
        v-if="hasStatus"
        :prod-data="radarData"
        :colors="radarColors"
        :az="scanAz"
        :omega="scanOmega"
        :start-time="scanStartTime"
        :angle-reso="scanAngleReso"
        :running="radarRunning"
        @az-change="onAzChange"
      />
      <button
        type="button"
        class="radar-switch"
        :class="{ 'is-on': radarRunning }"
        :aria-pressed="radarRunning"
        @click="toggleRadar"
      >
        {{ radarRunning ? '雷达：开' : '雷达：关' }}
      </button>
    </div>
  </div>
</template>

<script setup>
import { onMounted, ref } from 'vue'
import { timestampsEvery6Min, timestampsEvery3Min, allTimestamps, emptyTimestamps, randomTimestamps } from './mock/index.js'
import TimelinePicker from './components/timeline-picker/TimelinePicker.vue'
import RadarScan from './components/radar-scan/RadarScan.vue'
import { ProdRadialParser } from './service/ProdRadialParser.js'

const timestamps = timestampsEvery3Min.timestamps
const parser = ProdRadialParser.getInstance()
const radarData = ref(null)
/** 等 /status 回来再挂组件，否则扫描钟是空的。 */
const hasStatus = ref(false)
const scanAz = ref(0)
const scanOmega = ref(0)
const scanStartTime = ref(0)
const scanAngleReso = ref(0)
const radarRunning = ref(false)
const radarColors = [
  '#0C1E3100',
  '#0C1E3100',
  '#00aca4',
  '#c0c0fe',
  '#7a72ee',
  '#1e26d0',
  '#a6fca8',
  '#00ea00',
  '#10921a',
  '#fcf464',
  '#c8c802',
  '#8c8c00',
  '#feacac',
  '#fe6454',
  '#ee0230',
  '#d48efe',
  '#aa24fa'
]

function applyScanStatus(status) {
  scanAz.value = status.az
  scanOmega.value = status.omega
  scanStartTime.value = status.startTime
  scanAngleReso.value = status.angleReso
}

function resetScanStatus() {
  radarData.value = null
  scanAz.value = 0
  scanOmega.value = 0
  scanStartTime.value = 0
  scanAngleReso.value = 0
}

/** 开雷达必须先对钟，不能沿用关之前的针位。 */
async function startRadar() {
  try {
    const res = await fetch('http://127.0.0.1:8000/status')
    if (!res.ok) return
    applyScanStatus(await res.json())
    hasStatus.value = true
    radarRunning.value = true
  } catch {
    // 拉不到扫描钟就不转
  }
}

function stopRadar() {
  radarRunning.value = false
  resetScanStatus()
}

function toggleRadar() {
  if (radarRunning.value) stopRadar()
  else startRadar()
}

onMounted(startRadar)

async function onAzChange(az) {
  if (!radarRunning.value) return
  try {
    const res = await fetch(`http://127.0.0.1:8000/prod/${az}`)
    if (!res.ok) return
    radarData.value = parser.parse(await res.json())
  } catch {
    // 后端没起来时扫描针仍转
  }
}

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
  position: fixed;
  inset: 0;
  overflow: hidden;
  background: #000;
}

.radar-panel {
  position: relative;
  width: 100%;
  height: 100%;
}

.radar-switch {
  position: absolute;
  top: max(16px, env(safe-area-inset-top));
  right: max(16px, env(safe-area-inset-right));
  z-index: 2;
  min-width: 112px;
  min-height: 44px;
  padding: 0 20px;
  border: 1px solid rgba(148, 163, 184, 0.45);
  border-radius: 999px;
  background: rgba(15, 23, 42, 0.78);
  color: #e2e8f0;
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
  touch-action: manipulation;
  backdrop-filter: blur(8px);
  transition: background 0.2s, border-color 0.2s, color 0.2s, box-shadow 0.2s;
}

.radar-switch:hover {
  border-color: rgba(226, 232, 240, 0.7);
}

.radar-switch:focus-visible {
  outline: 2px solid #93c5fd;
  outline-offset: 2px;
}

.radar-switch.is-on {
  border-color: #4ade80;
  background: rgba(22, 101, 52, 0.72);
  color: #bbf7d0;
  box-shadow: 0 0 0 3px rgba(74, 222, 128, 0.22);
}
</style>
