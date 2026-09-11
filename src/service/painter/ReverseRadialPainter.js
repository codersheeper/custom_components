import { ProdPainter } from './ProdPainter.js';

/**
 * ReverseRadialPainter - 屏幕空间光栅化版本
 *
 * 与原版（对象空间遍历 / 极坐标射线投射）不同，本版本改为：
 *   固定遍历 Canvas 的每一个像素 (x, y)，对每个像素做“笛卡尔坐标 -> 极坐标”
 *   的反解（距离 + 方位角），再通过二分查找定位最近的径向，从而查表着色。
 *
 * 优点：
 *   - 计算规模固定为 W * H，与 zoom / 雷达覆盖半径无关，避免了深缩放时
 *     射线长度爆炸导致的性能雪崩。
 *   - 不再需要按象限拆分处理 to/tv 斜率的特殊逻辑，代码路径统一。
 */
export class ReverseRadialPainter extends ProdPainter {
  constructor(options = {}) {
    super(options);

    // 基础属性
    this.setSize(options.width || 0, options.height || 0);
    this.setZoom(options.zoom);
    this.setCenter(options.centerX || 0, options.centerY || 0);

    // 径向产品特有属性
    this.rangeReso = options.rangeReso || 0;    // 距离分辨率
    this.angleReso = options.angleReso || 0;    // 角度分辨率
    this.startRange = options.startRange || 0;   // 起始距离
    this.prodData = options.prodData || null;  // 产品数据
  }

  /** 获取距离分辨率。 */
  getRangeReso() {
    return this.rangeReso;
  }

  /** 设置距离分辨率。 */
  setRangeReso(value) {
    this.rangeReso = value;
  }

  setStartRange(value) {
    this.startRange = value;
  }

  getStartRange(value) {
    return this.startRange
  }

  setAngleReso(value) {
    this.angleReso = value
  }

  /** 获取角度分辨率。 */
  getAngleReso() {
    return this.angleReso;
  }

  /** 获取产品数据。 */
  getProdData() {
    return this.prodData;
  }

  /** 设置产品数据。 */
  setProdData(value) {
    this.prodData = value;
  }

  /** 解压缩单个Data字符串 */
  _decompressData(dataStr) {
    const decompressed = [];
    let i = 0;

    while (i < dataStr.length) {
      const char = dataStr.charAt(i);

      if (char >= "0" && char <= "Z") {
        // 大写字母表示重复次数
        const repeatCount = this._decodeData(char);
        i++;

        if (i < dataStr.length) {
          const value = this._decodeData(dataStr.charAt(i));
          // 将值重复repeatCount次
          for (let j = 0; j < repeatCount; j++) {
            decompressed.push(value);
          }
        }
        i++;
      } else {
        // 数字或小写字母表示单个值
        decompressed.push(this._decodeData(char));
        i++;
      }
    }

    return decompressed;
  }

  /** 解压缩所有ProdData中的Data数据（公开方法，供外部调用）*/
  decompressAllData(radialData) {
    if (!radialData || !radialData.ProdData) {
      return radialData;
    }

    const decompressedData = {
      ...radialData,
      ProdData: radialData.ProdData.map(item => ({
        ...item,
        DecompressedData: this._decompressData(item.Data)
      }))
    };

    return decompressedData;
  }

  /**
   * 对方位角数组做二分查找，返回距离目标角度最近的径向索引。
   * azArray 必须已按升序排序，取值范围 [0, 360)。
   * 正确处理 0/360 边界的环绕（circular）比较。
   */
  _findNearestAzimuthIndex(azArray, angle) {
    const n = azArray.length;
    if (n === 1) {
      return 0;
    }

    const first = azArray[0];
    const last = azArray[n - 1];

    // 角度落在 last -> 360/0 -> first 这段环绕区间内
    if (angle <= first || angle >= last) {
      const distToFirst = (first - angle + 360) % 360;
      const distToLast = (angle - last + 360) % 360;
      return distToFirst <= distToLast ? 0 : n - 1;
    }

    let lo = 0;
    let hi = n - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (azArray[mid] <= angle) {
        lo = mid;
      } else {
        hi = mid;
      }
    }

    return (angle - azArray[lo] <= azArray[hi] - angle) ? lo : hi;
  }

  /**
   * 计算两个方位角之间的最小环绕角度差（0~180）。
   */
  _angularDiff(a, b) {
    const diff = Math.abs(a - b) % 360;
    return diff > 180 ? 360 - diff : diff;
  }

  drawImage(ctx, radialData, colorArray, colorIndices) {
    if (!ctx || !radialData || !radialData.ProdData || radialData.ProdData.length === 0 || !colorArray) {
      return;
    }

    const canvas_width = ctx.canvas.width;
    const canvas_height = ctx.canvas.height;
    // Pixels Per Meter
    const ppm = this.getPPM();
    const angleReso = this.getAngleReso();
    const startRange = this.getStartRange();
    const rangeReso = this.getRangeReso();
    const center = this.getCenter();
    const centerX = Math.round(center.x);
    const centerY = Math.round(center.y);
    const meterPerPixel = ppm > 0 ? 1 / ppm : 0;

    if (ppm <= 0 || rangeReso <= 0) {
      return;
    }

    const imageData = ctx.createImageData(canvas_width, canvas_height);
    const imageBuffer = imageData.data;
    const colorTable = this._buildColorTable(colorArray);

    // ---- 1. 预处理：按方位角升序排序所有径向，构建二分查找用的角度表 ----
    const radials = radialData.ProdData
      .map(item => ({
        az: ((Math.round((item.Az + Number.EPSILON) * 10) / 10) % 360 + 360) % 360,
        data: item.DecompressedData
      }))
      .filter(r => r.data && r.data.length > 0)
      .sort((a, b) => a.az - b.az);

    const radialCount = radials.length;
    if (radialCount === 0) {
      return;
    }

    const azArray = new Float64Array(radialCount);
    for (let i = 0; i < radialCount; i++) {
      azArray[i] = radials[i].az;
    }

    for (let y = 0; y < canvas_height; y++) {
      const dy = centerY - y; // 屏幕坐标系 -> 正北方向偏移（向上为正）

      for (let x = 0; x < canvas_width; x++) {
        const dx = x - centerX;

        // ---- 距离反解 ----
        const pixelDistance = Math.sqrt(dx * dx + dy * dy);
        const actualDistance = Math.floor(pixelDistance * meterPerPixel);
        const rangeIdx = Math.floor((actualDistance - startRange) / rangeReso);

        if (rangeIdx < 0) {
          continue;
        }

        let angle = Math.atan2(dx, dy) * (180 / Math.PI);
        if (angle < 0) {
          angle += 360;
        }

        // ---- 二分查找最近径向 ----
        const radialIdx = this._findNearestAzimuthIndex(azArray, angle);
        const matchedAz = azArray[radialIdx];

        // 若与最近径向的角度偏差超过一个波束宽度，说明该像素不在任何径向覆盖范围内
        if (this._angularDiff(angle, matchedAz) > angleReso) {
          continue;
        }

        const data = radials[radialIdx].data;
        if (rangeIdx >= data.length) {
          continue;
        }

        const color = colorTable[data[rangeIdx]];
        if (!color || color[3] === 0) {
          continue;
        }

        const bufferIndex = (y * canvas_width + x) * 4;
        imageBuffer[bufferIndex] = color[0];
        imageBuffer[bufferIndex + 1] = color[1];
        imageBuffer[bufferIndex + 2] = color[2];
        imageBuffer[bufferIndex + 3] = color[3];
      }
    }

    ctx.putImageData(imageData, 0, 0);
    ctx.getImageData(0, 0, 1, 1);
  }

  _buildColorTable(colorArray) {
    return colorArray.map(color => this._parseColor(color));
  }

  _parseColor(color) {
    if (typeof color !== "string") {
      return [0, 0, 0, 0];
    }

    const value = color.trim();
    if (value[0] === "#") {
      return this._parseHexColor(value);
    }

    const rgbaMatch = value.match(/^rgba?\(([^)]+)\)$/i);
    if (rgbaMatch) {
      const parts = rgbaMatch[1].split(",").map(part => part.trim());
      const r = Math.max(0, Math.min(255, Number(parts[0]) || 0));
      const g = Math.max(0, Math.min(255, Number(parts[1]) || 0));
      const b = Math.max(0, Math.min(255, Number(parts[2]) || 0));
      const a = parts[3] == null ? 255 : Math.round(Math.max(0, Math.min(1, Number(parts[3]) || 0)) * 255);
      return [r, g, b, a];
    }

    return [0, 0, 0, 0];
  }

  _parseHexColor(color) {
    let hex = color.slice(1);
    if (hex.length === 3 || hex.length === 4) {
      hex = hex.split("").map(char => char + char).join("");
    }

    if (hex.length !== 6 && hex.length !== 8) {
      return [0, 0, 0, 0];
    }

    const r = parseInt(hex.slice(0, 2), 16);
    const g = parseInt(hex.slice(2, 4), 16);
    const b = parseInt(hex.slice(4, 6), 16);
    const a = hex.length === 8 ? parseInt(hex.slice(6, 8), 16) : 255;
    return [r, g, b, a];
  }

  /** 解码数据值。 */
  _decodeData(vdx) {
    if (vdx >= "0" && vdx <= "9") {
      return vdx.charCodeAt() - 48; // 0-9
    } else if (vdx >= "A" && vdx <= "Z") {
      return vdx.charCodeAt() - 55; // 10-35
    } else if (vdx >= "a" && vdx <= "z") {
      return vdx.charCodeAt() - 61 - 36; // 0-35
    } else {
      return 1;
    }
  }

  /** 检查点是否在矩形内。 */
  _queryPtInRect(checkPoint, rectPoints) {
    return !(
      checkPoint[0] < rectPoints[0][0] ||
      checkPoint[0] > rectPoints[1][0] ||
      checkPoint[1] < rectPoints[0][1] ||
      checkPoint[1] > rectPoints[2][1]
    );
  }

}
