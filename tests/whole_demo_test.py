"""Exercise actual offline builds, source binding and approval gates."""
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest
from zipfile import ZipFile

SCRIPTS = Path(__file__).resolve().parents[1] / 'agent/数学建模解答助手/skills/mm-2-Web动画实现规范/scripts'
sys.path.insert(0, str(SCRIPTS))
from whole_demo import build, write_qa, digest, read_json, write_json, HTML_NAME, verify_output, DESKTOP_VIEWPORTS


class WholeDemoTest(unittest.TestCase):
    def setUp(self):
        self.temp = TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.project = self.root / '中文 工程'
        self.project.mkdir()
        self.out = self.root / 'animation'
        self.config = {'protocol':'whole-problem-v1','title':'Test', 'question_ids':['q01'],
            'entry':'page.html','data':'data.json','styles':[],'scripts':[], 'vendors':[],
            'design':{'viewer_question':'why','subject':'test','rationale':'mechanism','causal_chain':['a','b'], 'mechanisms':[{'id':'capacity'}]},
            'evidence':[{'id':'load','kind':'observed','source':'facts','anchor':'table','pointer':'/load'}],
            'checks':[{'id':'capacity','control':{'selector':'#capacity'},'figure':'svg','expected_feedback':'updates'}]}
        (self.project / 'page.html').write_text('<html><!--S2:STYLES--><body><svg></svg><script type="application/json"><!--S2:DATA--></script><!--S2:VENDORS--><!--S2:SCRIPTS--></body></html>', encoding='utf-8')
        write_json(self.project / 'data.json', {'load':{'$evidence':'load'}})
        write_json(self.root / 'facts.json', {'load':7})
        write_json(self.root / 'contract.json', {'tasks':[{'question_id':'q01'}]})
        (self.root / 'analysis.md').write_text('Actual reviewed input',encoding='utf-8')

    def build(self, **kwargs):
        write_json(self.project / 'demo.json', self.config)
        return build(self.project, self.out, contract=self.root/'contract.json',facts=self.root/'facts.json',sources=[self.root/'analysis.md'], **kwargs)

    def test_bound_input_and_offline_archive(self):
        self.build()
        html = (self.out / HTML_NAME).read_text(encoding='utf-8')
        self.assertIn('"load": 7',html)
        self.assertIn('globalThis.S2Story', html)
        self.assertIn('globalThis.S2Svg', html)
        self.assertIn('morphdom-2.7.4', read_json(self.out/'_animation_manifest.json')['vendors'])
        self.assertEqual(read_json(self.out/'_animation_manifest.json')['runtime']['story-player.js'],
                         digest(SCRIPTS.parent/'assets/whole-problem/runtime/story-player.js'))
        with ZipFile(self.out/'animation-offline.zip') as archive:
            self.assertEqual(archive.read(HTML_NAME),(self.out/HTML_NAME).read_bytes())
        self.assertEqual(write_qa(self.out,self.root/'qa.json')['status'],'NOT_TESTED')

    def test_rejects_missing_coverage_and_mechanism(self):
        self.config['question_ids']=['q02']
        with self.assertRaisesRegex(ValueError,'覆盖|不一致'): self.build()
        self.config['question_ids']=['q01']
        self.config['checks']=[]
        with self.assertRaisesRegex(ValueError,'浏览器'): self.build()

    def test_rejects_external_resource_and_host_path(self):
        self.config['scripts']=['app.js']
        (self.project/'app.js').write_text('fetch("https://example.com")',encoding='utf-8')
        with self.assertRaisesRegex(ValueError,'外部加载'): self.build()
        self.config['scripts']=['../analysis.md']
        with self.assertRaisesRegex(ValueError,'超出'): self.build()

    def test_modified_html_and_stale_browser_evidence(self):
        self.build()
        write_json(self.root/'browser.json',{'html_sha256':'old','status':'PASS'})
        with self.assertRaisesRegex(ValueError,'当前'): write_qa(self.out,self.root/'qa.json',self.root/'browser.json')
        with (self.out/HTML_NAME).open('a',encoding='utf-8') as handle: handle.write('changed')
        with self.assertRaisesRegex(ValueError,'修改'): verify_output(self.out)

    def test_reference_cannot_be_approved(self):
        self.build(reference=True)
        qa=write_qa(self.out,self.root/'qa.json')
        self.assertEqual(qa['status'],'NOT_TESTED')
        self.assertIn('WP0-正式来源',[i['item_id'] for i in qa['items']])

    def test_claim_handoff_is_version_bound_and_remains_unreviewed(self):
        self.config['semantic_context']={'analysis_status':'pending','result_status':'illustrative'}
        self.config['claims']=[{'id':'load-observation','text':'当前输入给定负载7','scope':'仅本次输入','evidence_ids':['load']}]
        self.build()
        review=read_json(self.out/'semantic_review_input.json')
        self.assertEqual(review['html_sha256'],digest(self.out/HTML_NAME))
        self.assertEqual(review['quality_sha256'],digest(self.out/'quality_report.json'))
        self.assertEqual(review['claims'][0]['evidence'][0]['source'],'facts')
        self.assertEqual(review['claims'][0]['review_status'],'NOT_TESTED')
        self.assertEqual(write_qa(self.out,self.root/'qa.json')['status'],'NOT_TESTED')
        self.config['claims'][0]['evidence_ids']=['unknown']
        with self.assertRaisesRegex(ValueError,'未登记'): self.build()

    def test_legacy_design_warns_and_uses_desktop_sizes(self):
        self.build()
        quality = read_json(self.out/'quality_report.json')
        self.assertTrue(any('教学设计' in w for w in quality['warnings']))
        self.assertTrue(any('quantities' in w for w in quality['warnings']))
        self.assertEqual(quality['viewports'], DESKTOP_VIEWPORTS)
        self.assertNotIn(390, [v['width'] for v in quality['viewports']])

    def test_assertion_requires_independent_basis(self):
        self.config['checks'][0]['assertions'] = [{'selector':'#value','equals':30}]
        with self.assertRaisesRegex(ValueError,'basis'): self.build()

    def test_quantity_projection_binds_source_and_scalar_assertion(self):
        self.config['quantities']=[{'id':'power','data_pointer':'/load','unit':'kWh',
            'display_unit':'kW','factor':6}]
        self.config['checks'][0]['assertions']=[{'selector':'#power','quantity':'power','basis':'时段电量按10分钟换算'}]
        self.build()
        quality=read_json(self.out/'quality_report.json')
        self.assertEqual(quality['resolved_quantities']['power']['value'],42)
        self.assertEqual(quality['checks'][0]['assertions'][0]['equals'],42)
        self.assertEqual(quality['checks'][0]['assertions'][0]['expected_unit'],'kW')
        write_json(self.root/'facts.json',{'load':5})
        self.build()
        self.assertEqual(read_json(self.out/'quality_report.json')['checks'][0]['assertions'][0]['equals'],30)
        self.config['checks'][0]['assertions'][0]['quantity']='missing'
        with self.assertRaisesRegex(ValueError,'未绑定'): self.build()
        self.config['checks'][0]['assertions'][0]['quantity']='power'
        self.config['quantities'][0]['factor']='six'
        with self.assertRaisesRegex(ValueError,'有限数'): self.build()
        self.config['quantities'][0].update(factor=6,prepend_pointer='/initial')
        write_json(self.project/'data.json',{'load':{'$evidence':'load'},'initial':1})
        write_json(self.root/'facts.json',{'load':[2,3]})
        self.config['checks'][0]['assertions'][0]['index']=1
        self.build()
        self.assertEqual(read_json(self.out/'quality_report.json')['resolved_quantities']['power']['value'],[6,12,18])

    def test_missing_browser_is_not_a_coverage_exception(self):
        self.build()
        write_json(self.root/'browser.json', {
            'html_sha256':digest(self.out/HTML_NAME),
            'quality_sha256':digest(self.out/'quality_report.json'),
            'status':'NOT_TESTED','mechanisms':[],'layouts':[]})
        qa = write_qa(self.out,self.root/'qa.json',self.root/'browser.json')
        self.assertEqual(qa['status'],'NOT_TESTED')

    def test_single_mode_cannot_claim_desktop_pass(self):
        self.build()
        write_json(self.root/'browser.json', {
            'html_sha256':digest(self.out/HTML_NAME),
            'quality_sha256':digest(self.out/'quality_report.json'),
            'status':'PASS','profile':'desktop-v1',
            'mechanisms':[{'id':'capacity','motion_mode':'reduce','status':'PASS'}],
            'layouts':[{'width':1440,'height':900,'motion_mode':'reduce','status':'PASS'}]})
        with self.assertRaisesRegex(ValueError,'双模式'):
            write_qa(self.out,self.root/'qa.json',self.root/'browser.json')


if __name__ == '__main__':
    unittest.main()
