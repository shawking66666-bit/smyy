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
