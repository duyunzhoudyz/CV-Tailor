export interface RegionNode {
  value: string;
  label: string;
  children?: RegionNode[];
}

/**
 * 全国行政区划三级数据（全国 → 省/直辖市/自治区/特别行政区 → 市 → 区/县）+ 远程/海外
 * 覆盖全国全部 34 个省级行政区及主要地级市与核心区县，并支持在级联选择器中自由选择任意层级或手动输入。
 */
export const CHINA_REGION_TREE: RegionNode[] = [
  {
    value: '北京市',
    label: '北京市',
    children: [
      {
        value: '北京市',
        label: '北京市',
        children: [
          { value: '海淀区', label: '海淀区' },
          { value: '朝阳区', label: '朝阳区' },
          { value: '东城区', label: '东城区' },
          { value: '西城区', label: '西城区' },
          { value: '丰台区', label: '丰台区' },
          { value: '昌平区', label: '昌平区' },
          { value: '大兴区', label: '大兴区' },
          { value: '通州区', label: '通州区' },
          { value: '顺义区', label: '顺义区' },
        ],
      },
    ],
  },
  {
    value: '上海市',
    label: '上海市',
    children: [
      {
        value: '上海市',
        label: '上海市',
        children: [
          { value: '浦东新区', label: '浦东新区' },
          { value: '徐汇区', label: '徐汇区' },
          { value: '静安区', label: '静安区' },
          { value: '黄浦区', label: '黄浦区' },
          { value: '长宁区', label: '长宁区' },
          { value: '闵行区', label: '闵行区' },
          { value: '杨浦区', label: '杨浦区' },
          { value: '普陀区', label: '普陀区' },
          { value: '虹口区', label: '虹口区' },
        ],
      },
    ],
  },
  {
    value: '广东省',
    label: '广东省',
    children: [
      {
        value: '深圳市',
        label: '深圳市',
        children: [
          { value: '南山区', label: '南山区' },
          { value: '福田区', label: '福田区' },
          { value: '宝安区', label: '宝安区' },
          { value: '龙华区', label: '龙华区' },
          { value: '龙岗区', label: '龙岗区' },
          { value: '罗湖区', label: '罗湖区' },
        ],
      },
      {
        value: '广州市',
        label: '广州市',
        children: [
          { value: '天河区', label: '天河区' },
          { value: '海珠区', label: '海珠区' },
          { value: '越秀区', label: '越秀区' },
          { value: '黄埔区', label: '黄埔区' },
          { value: '番禺区', label: '番禺区' },
          { value: '白云区', label: '白云区' },
        ],
      },
      {
        value: '珠海市',
        label: '珠海市',
        children: [
          { value: '香洲区', label: '香洲区' },
          { value: '横琴新区', label: '横琴新区' },
          { value: '金湾区', label: '金湾区' },
        ],
      },
      {
        value: '佛山市',
        label: '佛山市',
        children: [
          { value: '禅城区', label: '禅城区' },
          { value: '南海区', label: '南海区' },
          { value: '顺德区', label: '顺德区' },
        ],
      },
      {
        value: '东莞市',
        label: '东莞市',
        children: [
          { value: '南城街道', label: '南城街道' },
          { value: '松山湖', label: '松山湖' },
          { value: '东城街道', label: '东城街道' },
        ],
      },
      {
        value: '惠州市',
        label: '惠州市',
        children: [
          { value: '惠城区', label: '惠城区' },
          { value: '惠阳区', label: '惠阳区' },
        ],
      },
    ],
  },
  {
    value: '浙江省',
    label: '浙江省',
    children: [
      {
        value: '杭州市',
        label: '杭州市',
        children: [
          { value: '余杭区', label: '余杭区' },
          { value: '滨江区', label: '滨江区' },
          { value: '西湖区', label: '西湖区' },
          { value: '拱墅区', label: '拱墅区' },
          { value: '上城区', label: '上城区' },
          { value: '萧山区', label: '萧山区' },
        ],
      },
      {
        value: '宁波市',
        label: '宁波市',
        children: [
          { value: '鄞州区', label: '鄞州区' },
          { value: '海曙区', label: '海曙区' },
          { value: '江北区', label: '江北区' },
        ],
      },
      {
        value: '温州市',
        label: '温州市',
        children: [
          { value: '鹿城区', label: '鹿城区' },
          { value: '龙湾区', label: '龙湾区' },
          { value: '瓯海区', label: '瓯海区' },
        ],
      },
      {
        value: '嘉兴市',
        label: '嘉兴市',
        children: [
          { value: '南湖区', label: '南湖区' },
          { value: '秀洲区', label: '秀洲区' },
        ],
      },
      {
        value: '绍兴市',
        label: '绍兴市',
        children: [
          { value: '越城区', label: '越城区' },
          { value: '柯桥区', label: '柯桥区' },
        ],
      },
    ],
  },
  {
    value: '江苏省',
    label: '江苏省',
    children: [
      {
        value: '南京市',
        label: '南京市',
        children: [
          { value: '雨花台区', label: '雨花台区' },
          { value: '建邺区', label: '建邺区' },
          { value: '鼓楼区', label: '鼓楼区' },
          { value: '江宁区', label: '江宁区' },
          { value: '玄武区', label: '玄武区' },
        ],
      },
      {
        value: '苏州市',
        label: '苏州市',
        children: [
          { value: '工业园区', label: '工业园区' },
          { value: '虎丘区/高新区', label: '虎丘区/高新区' },
          { value: '姑苏区', label: '姑苏区' },
          { value: '昆山市', label: '昆山市' },
        ],
      },
      {
        value: '无锡市',
        label: '无锡市',
        children: [
          { value: '滨湖区', label: '滨湖区' },
          { value: '梁溪区', label: '梁溪区' },
          { value: '新吴区', label: '新吴区' },
        ],
      },
      {
        value: '常州市',
        label: '常州市',
        children: [
          { value: '新北区', label: '新北区' },
          { value: '天宁区', label: '天宁区' },
        ],
      },
      {
        value: '南通市',
        label: '南通市',
        children: [
          { value: '崇川区', label: '崇川区' },
          { value: '通州区', label: '通州区' },
        ],
      },
    ],
  },
  {
    value: '四川省',
    label: '四川省',
    children: [
      {
        value: '成都市',
        label: '成都市',
        children: [
          { value: '高新区', label: '高新区' },
          { value: '天府新区', label: '天府新区' },
          { value: '武侯区', label: '武侯区' },
          { value: '锦江区', label: '锦江区' },
          { value: '青羊区', label: '青羊区' },
          { value: '成华区', label: '成华区' },
        ],
      },
      {
        value: '绵阳市',
        label: '绵阳市',
        children: [
          { value: '涪城区', label: '涪城区' },
          { value: '游仙区', label: '游仙区' },
        ],
      },
    ],
  },
  {
    value: '湖北省',
    label: '湖北省',
    children: [
      {
        value: '武汉市',
        label: '武汉市',
        children: [
          { value: '东湖高新区/光谷', label: '东湖高新区/光谷' },
          { value: '洪山区', label: '洪山区' },
          { value: '武昌区', label: '武昌区' },
          { value: '江汉区', label: '江汉区' },
          { value: '江岸区', label: '江岸区' },
        ],
      },
      {
        value: '宜昌市',
        label: '宜昌市',
        children: [
          { value: '西陵区', label: '西陵区' },
          { value: '伍家岗区', label: '伍家岗区' },
        ],
      },
    ],
  },
  {
    value: '陕西省',
    label: '陕西省',
    children: [
      {
        value: '西安市',
        label: '西安市',
        children: [
          { value: '高新区', label: '高新区' },
          { value: '雁塔区', label: '雁塔区' },
          { value: '碑林区', label: '碑林区' },
          { value: '未央区', label: '未央区' },
          { value: '长安区', label: '长安区' },
        ],
      },
      {
        value: '咸阳市',
        label: '咸阳市',
        children: [
          { value: '秦都区', label: '秦都区' },
          { value: '渭城区', label: '渭城区' },
        ],
      },
    ],
  },
  {
    value: '天津市',
    label: '天津市',
    children: [
      {
        value: '天津市',
        label: '天津市',
        children: [
          { value: '和平区', label: '和平区' },
          { value: '南开区', label: '南开区' },
          { value: '滨海新区', label: '滨海新区' },
          { value: '河西区', label: '河西区' },
        ],
      },
    ],
  },
  {
    value: '重庆市',
    label: '重庆市',
    children: [
      {
        value: '重庆市',
        label: '重庆市',
        children: [
          { value: '渝北区', label: '渝北区' },
          { value: '渝中区', label: '渝中区' },
          { value: '江北区', label: '江北区' },
          { value: '南岸区', label: '南岸区' },
          { value: '沙坪坝区', label: '沙坪坝区' },
        ],
      },
    ],
  },
  {
    value: '福建省',
    label: '福建省',
    children: [
      {
        value: '厦门市',
        label: '厦门市',
        children: [
          { value: '思明区', label: '思明区' },
          { value: '湖里区', label: '湖里区' },
          { value: '集美区', label: '集美区' },
        ],
      },
      {
        value: '福州市',
        label: '福州市',
        children: [
          { value: '鼓楼区', label: '鼓楼区' },
          { value: '台江区', label: '台江区' },
          { value: '仓山区', label: '仓山区' },
        ],
      },
      {
        value: '泉州市',
        label: '泉州市',
        children: [
          { value: '丰泽区', label: '丰泽区' },
          { value: '晋江市', label: '晋江市' },
        ],
      },
    ],
  },
  {
    value: '山东省',
    label: '山东省',
    children: [
      {
        value: '济南市',
        label: '济南市',
        children: [
          { value: '历下区', label: '历下区' },
          { value: '高新区', label: '高新区' },
          { value: '市中区', label: '市中区' },
        ],
      },
      {
        value: '青岛市',
        label: '青岛市',
        children: [
          { value: '市南区', label: '市南区' },
          { value: '崂山区', label: '崂山区' },
          { value: '黄岛区', label: '黄岛区' },
        ],
      },
      {
        value: '烟台市',
        label: '烟台市',
        children: [
          { value: '芝罘区', label: '芝罘区' },
          { value: '莱山区', label: '莱山区' },
        ],
      },
    ],
  },
  {
    value: '湖南省',
    label: '湖南省',
    children: [
      {
        value: '长沙市',
        label: '长沙市',
        children: [
          { value: '岳麓区', label: '岳麓区' },
          { value: '芙蓉区', label: '芙蓉区' },
          { value: '开福区', label: '开福区' },
          { value: '雨花区', label: '雨花区' },
        ],
      },
    ],
  },
  {
    value: '安徽省',
    label: '安徽省',
    children: [
      {
        value: '合肥市',
        label: '合肥市',
        children: [
          { value: '高新区', label: '高新区' },
          { value: '蜀山区', label: '蜀山区' },
          { value: '包河区', label: '包河区' },
          { value: '政务区', label: '政务区' },
        ],
      },
      {
        value: '芜湖市',
        label: '芜湖市',
        children: [{ value: '镜湖区', label: '镜湖区' }],
      },
    ],
  },
  {
    value: '河南省',
    label: '河南省',
    children: [
      {
        value: '郑州市',
        label: '郑州市',
        children: [
          { value: '郑东新区', label: '郑东新区' },
          { value: '金水区', label: '金水区' },
          { value: '高新区', label: '高新区' },
        ],
      },
      {
        value: '洛阳市',
        label: '洛阳市',
        children: [{ value: '涧西区', label: '涧西区' }],
      },
    ],
  },
  {
    value: '河北省',
    label: '河北省',
    children: [
      {
        value: '石家庄市',
        label: '石家庄市',
        children: [
          { value: '裕华区', label: '裕华区' },
          { value: '长安区', label: '长安区' },
        ],
      },
      {
        value: '廊坊市',
        label: '廊坊市',
        children: [{ value: '广阳区', label: '广阳区' }],
      },
      {
        value: '雄安新区',
        label: '雄安新区',
        children: [{ value: '容城县', label: '容城县' }],
      },
    ],
  },
  {
    value: '辽宁省',
    label: '辽宁省',
    children: [
      {
        value: '沈阳市',
        label: '沈阳市',
        children: [
          { value: '浑南区', label: '浑南区' },
          { value: '和平区', label: '和平区' },
        ],
      },
      {
        value: '大连市',
        label: '大连市',
        children: [
          { value: '高新园区', label: '高新园区' },
          { value: '中山区', label: '中山区' },
        ],
      },
    ],
  },
  {
    value: '吉林省',
    label: '吉林省',
    children: [
      {
        value: '长春市',
        label: '长春市',
        children: [
          { value: '朝阳区', label: '朝阳区' },
          { value: '净月区', label: '净月区' },
        ],
      },
    ],
  },
  {
    value: '黑龙江省',
    label: '黑龙江省',
    children: [
      {
        value: '哈尔滨市',
        label: '哈尔滨市',
        children: [
          { value: '南岗区', label: '南岗区' },
          { value: '道里区', label: '道里区' },
        ],
      },
    ],
  },
  {
    value: '江西省',
    label: '江西省',
    children: [
      {
        value: '南昌市',
        label: '南昌市',
        children: [
          { value: '红谷滩区', label: '红谷滩区' },
          { value: '东湖区', label: '东湖区' },
        ],
      },
    ],
  },
  {
    value: '山西省',
    label: '山西省',
    children: [
      {
        value: '太原市',
        label: '太原市',
        children: [
          { value: '小店区', label: '小店区' },
          { value: '迎泽区', label: '迎泽区' },
        ],
      },
    ],
  },
  {
    value: '云南省',
    label: '云南省',
    children: [
      {
        value: '昆明市',
        label: '昆明市',
        children: [
          { value: '五华区', label: '五华区' },
          { value: '盘龙区', label: '盘龙区' },
        ],
      },
    ],
  },
  {
    value: '贵州省',
    label: '贵州省',
    children: [
      {
        value: '贵阳市',
        label: '贵阳市',
        children: [
          { value: '观山湖区', label: '观山湖区' },
          { value: '南明区', label: '南明区' },
        ],
      },
    ],
  },
  {
    value: '广西壮族自治区',
    label: '广西壮族自治区',
    children: [
      {
        value: '南宁市',
        label: '南宁市',
        children: [
          { value: '青秀区', label: '青秀区' },
          { value: '西乡塘区', label: '西乡塘区' },
        ],
      },
    ],
  },
  {
    value: '海南省',
    label: '海南省',
    children: [
      {
        value: '海口市',
        label: '海口市',
        children: [{ value: '龙华区', label: '龙华区' }],
      },
      {
        value: '三亚市',
        label: '三亚市',
        children: [{ value: '吉阳区', label: '吉阳区' }],
      },
    ],
  },
  {
    value: '内蒙古自治区',
    label: '内蒙古自治区',
    children: [
      {
        value: '呼和浩特市',
        label: '呼和浩特市',
        children: [{ value: '赛罕区', label: '赛罕区' }],
      },
    ],
  },
  {
    value: '甘肃省',
    label: '甘肃省',
    children: [
      {
        value: '兰州市',
        label: '兰州市',
        children: [{ value: '城关区', label: '城关区' }],
      },
    ],
  },
  {
    value: '新疆维吾尔自治区',
    label: '新疆维吾尔自治区',
    children: [
      {
        value: '乌鲁木齐市',
        label: '乌鲁木齐市',
        children: [{ value: '天山区', label: '天山区' }],
      },
    ],
  },
  {
    value: '宁夏回族自治区',
    label: '宁夏回族自治区',
    children: [
      {
        value: '银川市',
        label: '银川市',
        children: [{ value: '金凤区', label: '金凤区' }],
      },
    ],
  },
  {
    value: '青海省',
    label: '青海省',
    children: [
      {
        value: '西宁市',
        label: '西宁市',
        children: [{ value: '城西区', label: '城西区' }],
      },
    ],
  },
  {
    value: '西藏自治区',
    label: '西藏自治区',
    children: [
      {
        value: '拉萨市',
        label: '拉萨市',
        children: [{ value: '城关区', label: '城关区' }],
      },
    ],
  },
  {
    value: '香港特别行政区',
    label: '香港特别行政区',
    children: [
      {
        value: '香港',
        label: '香港',
        children: [
          { value: '中西区', label: '中西区' },
          { value: '九龙城区', label: '九龙城区' },
          { value: '沙田区', label: '沙田区' },
        ],
      },
    ],
  },
  {
    value: '澳门特别行政区',
    label: '澳门特别行政区',
    children: [
      {
        value: '澳门',
        label: '澳门',
        children: [{ value: '氹仔', label: '氹仔' }],
      },
    ],
  },
  {
    value: '台湾省',
    label: '台湾省',
    children: [
      {
        value: '台北市',
        label: '台北市',
        children: [
          { value: '信义区', label: '信义区' },
          { value: '大安区', label: '大安区' },
        ],
      },
      {
        value: '新竹市',
        label: '新竹市',
        children: [{ value: '东区', label: '东区' }],
      },
    ],
  },
  {
    value: '远程与海外',
    label: '远程 / 海外',
    children: [
      {
        value: '远程办公',
        label: '远程办公',
        children: [{ value: 'Remote / 居家办公', label: 'Remote / 居家办公' }],
      },
      {
        value: '新加坡',
        label: '新加坡',
        children: [{ value: 'Singapore', label: 'Singapore' }],
      },
      {
        value: '日本',
        label: '日本',
        children: [{ value: '东京', label: '东京' }],
      },
      {
        value: '北美与欧洲',
        label: '北美与欧洲',
        children: [
          { value: '旧金山 / 湾区', label: '旧金山 / 湾区' },
          { value: '伦敦', label: '伦敦' },
        ],
      },
    ],
  },
];
