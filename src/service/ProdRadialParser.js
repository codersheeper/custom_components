/**
 * 径向产品数据解析器（单例模式）
 * 用于解析雷达径向产品数据
 * @class ProdRadialParser
 * @author pyw
 * @since 1.0.0
 */
export class ProdRadialParser {
  
  /**
   * 单例实例
   * @private
   * @static
   */
  static #instance = null;
  
  /**
   * 私有构造函数
   * @private
   * @param {Object} [options={}] - 解析器配置选项
   * @param {number} [options.maxRange=0] - 最大探测距离（公里）
   * @param {number} [options.angleResolution=1] - 角度分辨率（度）
   * @param {number} [options.rangeResolution=1] - 距离分辨率（公里）
   */
  constructor(options = {}) {
    if (ProdRadialParser.#instance) {
      throw new Error('ProdRadialParser is a singleton class. Use getInstance() instead.');
    }
    
    this.parsedData = null;
  }
  
  /**
   * 获取单例实例
   * @static
   * @method getInstance
   * @param {Object} [options={}] - 解析器配置选项（仅在首次创建时有效）
   * @returns {ProdRadialParser} 单例实例
   */
  static getInstance(options = {}) {
    if (!ProdRadialParser.#instance) {
      ProdRadialParser.#instance = new ProdRadialParser(options);
    }
    return ProdRadialParser.#instance;
  }
  
  /**
   * 解析径向产品数据
   * @method parse
   * @param {string|Object} data - API返回的响应数据
   * @returns {Object} 解析后的数据对象，包含RangeReso、AngleReso、StartRange、prodData
   * @throws {Error} 当数据格式不正确时抛出错误
   */
  parse(data) {
    try {
      
      // 处理字符串格式的响应数据
      let dataObj;
      if (typeof data === 'string') {
        // 去掉 "10000:" 前缀，然后解析JSON
        const jsonStartIndex = data.indexOf('{');
        if (jsonStartIndex !== -1) {
          const jsonString = data.substring(jsonStartIndex);
          dataObj = JSON.parse(jsonString);
        } else {
          throw new Error('Invalid response data format');
        }
      } else if (typeof data === 'object') {
        dataObj = data;
      } else {
        throw new Error('Response data must be string or object');
      }

      // 验证必要的数据字段
      if (!dataObj.ProdData || !dataObj.ProdParam) {
        throw new Error('Missing required data fields: ProdData or ProdParam');
      }
      
      // 提取参数信息
      // 基础参数
      const prodParam = dataObj.ProdParam[0];
      const prodHeader = dataObj.ProdHeader;
      const rangeReso = prodParam?.RangeReso;
      const angleReso = prodParam?.AngleReso;
      const startRange = prodParam?.StartRange;
      const startTime = prodHeader?.StartTime;
      const dataType = prodParam?.DataType;
      const taskName = prodHeader?.TaskName;
      const prodType = prodHeader?.ProdType;
      const prodName = prodHeader?.ProdName;

      // 可缺省参数
      const range = prodParam?.Range;
      const top = prodParam?.Top;
      const bottom = prodParam?.Bottom;
      const rowReso = prodParam?.RowReso;
      const rowSideLength = prodParam?.RowSideLength;
      const colReso = prodParam?.ColReso;
      const colSideLength = prodParam?.ColSideLength;

      // 构建返回的数据对象
      this.parsedData = {
        TaskName: taskName,
        StartRange: startRange,
        StartTime: startTime,
        ProdData: dataObj.ProdData,
        DataType: dataType,
        ProdType: prodType,
        ProdName: prodName,

        ...(range != null && { Range: range }),
        ...(angleReso != null && { AngleReso: angleReso }),
        ...(rangeReso != null && { RangeReso: rangeReso }),

        ...(top != null && { Top: top }),
        ...(bottom != null && { Bottom: bottom }),
        ...(rowReso != null && { RowReso: rowReso }),
        ...(rowSideLength != null && { RowSideLength: rowSideLength }),
        ...(colReso != null && { ColReso: colReso }),
        ...(colSideLength != null && { ColSideLength: colSideLength }),
      };
      
      return this.parsedData;
    } catch (error) {
      throw new Error(`Failed to parse radial data: ${error.message}`);
    }
  }
  
  /**
   * 获取解析后的数据
   * @method getParsedData
   * @returns {Object|null} 解析后的数据对象，未解析时返回null
   */
  getParsedData() {
    return this.parsedData;
  }
  
  /**
   * 重置解析器状态
   * @method reset
   */
  reset() {
    this.parsedData = null;
  }
  
}
