"""Opt-in actual-browser regression for the shared S2 verifier; no mocked page."""
import os
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest

SCRIPTS = Path(__file__).resolve().parents[1] / 'agent/数学建模解答助手/skills/mm-2-Web动画实现规范/scripts'
sys.path.insert(0, str(SCRIPTS))
from whole_demo import build, write_json
from whole_demo_browser import run


@unittest.skipUnless(os.environ.get('S2_RUN_BROWSER_TESTS') == '1', 'Set S2_RUN_BROWSER_TESTS=1 with installed Playwright/Chromium')
class WholeDemoBrowserTest(unittest.TestCase):
    def test_real_actions_and_wrong_value_rejection_in_both_modes(self):
        with TemporaryDirectory() as temp:
            root = Path(temp)
            project = root/'project'
            project.mkdir()
            (project/'page.html').write_text('''<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<!--S2:STYLES--><body><label>电量<input id="energy" type="range" min="1" max="10" value="1"></label>
<output id="power" data-value="6">6</output><span id="power-unit">kW</span><svg id="scene" width="400" height="100"><circle id="dot" cx="20" cy="50" r="10"/></svg>
<script id="data" type="application/json"><!--S2:DATA--></script><!--S2:VENDORS--><!--S2:SCRIPTS--></body></html>''',encoding='utf-8')
            (project/'app.js').write_text('''const control=document.querySelector('#energy'), power=document.querySelector('#power'), dot=document.querySelector('#dot');
control.addEventListener('input',()=>{const watts=Number(control.value)/(1/6);power.textContent=String(watts);power.dataset.value=String(watts);dot.setAttribute('cx',String(20+Number(control.value)*30));});''',encoding='utf-8')
            write_json(project/'data.json',{})
            config={'protocol':'whole-problem-v1','title':'验收器回归夹具','question_ids':['q01'],
                'entry':'page.html','data':'data.json','styles':[],'scripts':['app.js'],
                'design':{'viewer_question':'时段电量如何变成功率','subject':'单位换算','rationale':'独立手算锚点',
                    'causal_chain':['电量','时长','功率'],'mechanisms':[{'id':'energy'}]},
                'evidence':[{'id':'fixture','kind':'assumption','reason':'验收器测试输入，不是赛题结果'}],
                'checks':[{'id':'energy','control':{'selector':'#energy','action':'range','value':5},
                    'figure':'#scene','readout':'#power','expected_feedback':'显示30并移动圆点',
                    'assertions':[{'selector':'#power','attribute':'data-value','equals':30,'basis':'独立手算5/(1/6)=30','unit_selector':'#power-unit','expected_unit':'kW'}]},
                    {'id':'keyboard','control':{'selector':'#energy','action':'press','value':'ArrowRight'},
                     'figure':'#scene','expected_feedback':'键盘改变原生滑块',
                     'assertions':[{'selector':'#power','equals':12,'basis':'初值1经右方向键变为2，2/(1/6)=12'}]},
                    {'id':'pointer','control':{'selector':'#energy','action':'drag','from':[0.1,0.5],'to':[0.85,0.5]},
                     'figure':'#scene','expected_feedback':'真实拖动改变圆点位置'}],
                'motion_checks':[{'id':'energy-transition','control':{'selector':'#energy','action':'range','value':8}}]}
            write_json(project/'demo.json',config)
            out=root/'animation'
            build(project,out,reference=True)
            report=run(out,root/'qa/browser.json',os.environ.get('S2_BROWSER_EXECUTABLE'))
            self.assertEqual(report['status'],'PASS',report)
            self.assertEqual(len(report['layouts']),6)
            self.assertEqual({c['motion_mode'] for c in report['mechanisms']},{'no-preference','reduce'})
            self.assertEqual(len(report['motion']),2)
            (project/'page.html').write_text((project/'page.html').read_text(encoding='utf-8').replace('id="power-unit">kW','id="power-unit">kWh'),encoding='utf-8')
            write_json(project/'demo.json',config)
            build(project,out,reference=True)
            wrong=run(out,root/'wrong/browser.json',os.environ.get('S2_BROWSER_EXECUTABLE'))
            self.assertEqual(wrong['status'],'FAIL')
            failures=[c for c in wrong['mechanisms'] if c['id']=='energy']
            self.assertTrue(all(c['figure_changed'] and c['status']=='FAIL' for c in failures))
            self.assertTrue(all(c['assertions'][0]['actual']=='30' and c['assertions'][0]['actual_unit']=='kWh' for c in failures))


if __name__ == '__main__':
    unittest.main()
