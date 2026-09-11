/** 产品绘制接口。 */
export class ProdPainter {

  /** 角度转弧度。 */
  static DEG2RAD = Math.PI / 180;

  /** 弧度转角度。 */
  static RAD2DEG = 180 / Math.PI;

  /** 构造函数。 */
  constructor(options = {}) {
    /** 画布宽度。 */
    this.width = 0;
    /** 画布高度。 */
    this.height = 0;
    /** 中心点 X 坐标。 */
    this.centerX = 0;
    /** 中心点 Y 坐标。 */
    this.centerY = 0;
    /** 地图缩放等级。 */
    this.zoom = 1;
    /** 地图中心纬度。 */
    this.latitude = 0;
    /** 最大范围。 */
    this.maxRange = 0;
    /** 像素比例值。 */
    this.ppm = 0;
  }

  drawImage(ctx, productData) {
    throw new Error('drawImage method must be implemented by subclass');
  }

  /** 设置画布尺寸。 */
  setSize(width, height) {
    this.width = width;
    this.height = height;
    this.centerX = width / 2;
    this.centerY = height / 2;
    this.ppm = this._calculatePPM();
  }

  /** 获取画布尺寸。 */
  getSize() {
    return {
      width: this.width,
      height: this.height
    };
  }

  /** 设置缩放级别。 */
  setZoom(zoom) {
    this.zoom = zoom;
    this.ppm = this._calculatePPM();
  }

  /** 获取缩放级别。 */
  getZoom() {
    return this.zoom;
  }

  /** 设置中心纬度。 */
  setLatitude(latitude) {
    this.latitude = Number.isFinite(latitude) ? latitude : 0;
    this.ppm = this._calculatePPM();
  }

  /** 获取中心纬度。 */
  getLatitude() {
    return this.latitude;
  }

  /** 设置中心点坐标。 */
  setCenter(x, y) {
    this.centerX = x;
    this.centerY = y;
  }

  /** 获取中心点坐标。 */
  getCenter() {
    return {
      x: this.centerX,
      y: this.centerY
    };
  }

  /** 设置最大范围。 */
  setMaxRange(range) {
    if (range <= 0) {
      console.error('ProdPainter: Invalid maxRange value');
      return;
    }
    this.maxRange = range;
    this.ppm = this._calculatePPM();
  }

  /** 获取最大范围。 */
  getMaxRange() {
    return this.maxRange;
  }

  /** 基于缩放级别计算 PPM 值。 */
  _calcTilePPM({ zoom, latitude }) {
    const lat = Number.isFinite(latitude) ? latitude : 0;
    const metersPerPixel =
      Math.cos(lat * Math.PI / 180) * 2 * Math.PI * 6378137 /
      (256 * Math.pow(2, zoom || 0));

    return metersPerPixel > 0 ? 1 / metersPerPixel : 0;
  }

  // _calcTilePPM({ zoom, latitude }) {
  //   const resolution = 20037508.3427892 * 2 / (256 * Math.pow(2, zoom || 0));
  //   return 1 / resolution;
  // }

  /** 计算像素比例值。 */
  _calculatePPM() {
    // this.ppm = this._calcTilePPM({ zoom: this.zoom }) || 0;

    this.ppm = this._calcTilePPM({
      zoom: this.zoom,
      latitude: this.latitude
    }) || 0;
    return this.ppm;
  }

  /** 获取当前像素比例值。 */
  getPPM() {
    return this.ppm;
  }

}
