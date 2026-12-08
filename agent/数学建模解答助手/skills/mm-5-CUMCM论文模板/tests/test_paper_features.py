"""迁入功能的真实渲染与检索边界回归，文献仅为测试夹具。"""
import importlib.util
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

SCRIPTS = Path(__file__).resolve().parents[1]/'scripts'
def load(name):
    spec = importlib.util.spec_from_file_location(name, SCRIPTS/(name+'.py'))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module
B = load('build_paper')
R = load('search_refs')

class PaperFeaturesTest(unittest.TestCase):
    def fixture(self):
        def fill(v):
            if isinstance(v, str): return v.replace(B.PLACEHOLDER, '测试内容')
            if isinstance(v, list): return [fill(x) for x in v]
            if isinstance(v, dict): return {k:fill(x) for k,x in v.items()}
            return v
        spec=fill(B.build_skeleton(1,False,None))
        spec['references']=[{'key':key,'citation':f'测试作者. 测试文献{key}[J]. 测试期刊, 2024.', 'source':'fixture','verified':True} for key in ['a','b']]
        spec['abstract']=[r'测试引用\cite{b}，见文献 \cite{a}，重复\supercite{b}。']
        return spec

    def test_cli_citation_order_matches_markdown_and_original_layout(self):
        with tempfile.TemporaryDirectory() as temp:
            root=Path(temp);path=root/'spec.json';path.write_text(json.dumps(self.fixture(),ensure_ascii=False),encoding='utf-8')
            done=subprocess.run([sys.executable,'-B',str(SCRIPTS/'build_paper.py'),'--spec',str(path),'--out',str(root),'--md-out',str(root/'paper.md'),'--allow-partial','--no-compile'],capture_output=True)
            self.assertEqual(done.returncode,0,done.stderr.decode('utf-8'))
            tex=(root/'main.tex').read_text(encoding='utf-8');md=(root/'paper.md').read_text(encoding='utf-8')
            self.assertIn(r'测试引用\upcite{b}，见文献 \cite{a}，重复\upcite{b}',tex)
            self.assertLess(tex.index(r'\bibitem{b}'),tex.index(r'\bibitem{a}'))
            self.assertIn('测试引用[1]，见文献 [2]，重复[1]',md)
            self.assertLess(md.index('[1] 测试作者. 测试文献b'),md.index('[2] 测试作者. 测试文献a'))
            self.assertNotIn(r'\tableofcontents',tex)
            self.assertIn(r'\section{问题重述}',tex)
            self.assertIn('【待用户补充附录】',tex)

    def test_unused_unknown_and_unverified_references_block(self):
        for change in ['unused','unknown','unverified']:
            with self.subTest(change=change):
                spec=self.fixture()
                if change=='unused':spec['references'].append({'key':'c','citation':'孤立文献','verified':True})
                elif change=='unknown':spec['abstract']=[r'未知\cite{c}']
                else:spec['references'][0]['verified']=False
                with self.assertRaises(SystemExit):B.validate_references(spec,'verified_auto')

    def test_longtable_and_different_same_name_figures(self):
        table={'caption':'测试长表','headers':['甲','乙'],'rows':[['1','2']]*26,'col_spec':'LY'}
        self.assertIn(r'\begin{longtable}{lc}','\n'.join(B.render_table(table)))
        with tempfile.TemporaryDirectory() as temp:
            root=Path(temp); copied=[]
            for name,data in [('a',b'first image fixture'),('b',b'second image fixture')]:
                (root/name).mkdir();(root/name/'same.png').write_bytes(data)
                B.render_figure({'path':f'{name}/same.png','caption':'测试图片'},root/'out',root,copied)
            spec=self.fixture()
            spec['questions'][0]['results']['figures']=[{'path':f'{name}/same.png','caption':'测试图片'} for name in ['a','b']]
            tex,_=B.render_tex(spec,root/'out',root,'verified_auto')
            md=B.render_markdown(spec,root/'out',root,'verified_auto',tex_content=tex)
            for image in copied:
                self.assertIn(image,tex)
                self.assertIn(']('+image+')',md)
            self.assertEqual(len(set(copied)),2)
            self.assertEqual({(root/'out'/x).read_bytes() for x in copied},{b'first image fixture',b'second image fixture'})

    def test_titles_authors_and_search_hits_require_separate_verification(self):
        title='A useful forecasting model'
        self.assertEqual(R.extract_title_guess('Smith J., et al. '+title+'[J]. Journal, 2024.'),title)
        self.assertEqual(R.extract_title_guess('Smith J. '+title+'[J]. Journal, 2024.'),title)
        self.assertEqual(R.extract_title_guess('Adele Cutler, D. Richard Cutler, John R. Stevens. Random Forests[J]. Springer, 2012.'),'Random Forests')
        records=R.parse_cnki_json_records([{'title':'测试文献题目','author':'John Smith;张三','year':'2024','journal':'期刊'}])
        self.assertEqual(records[0]['authors'],['John Smith','张三'])
        self.assertFalse(R.dedup_and_contract(records,5)[0]['verified'])

    def test_cnki_failure_falls_back_and_network_failure_cannot_verify(self):
        with patch.object(R.shutil,'which',return_value='cnki'),patch.object(R.subprocess,'run',side_effect=OSError('不可用')):
            self.assertIsNone(R.run_cnki_cli('测试',3))
        entry={'citation':'Smith J. A useful forecasting model[J]. Journal, 2024.','doi_or_url':'10.1000/test).','verified':True}
        with patch.object(R,'lookup_doi',return_value=None) as lookup:
            self.assertFalse(R.verify_entry(entry)[0]);lookup.assert_called_once_with('10.1000/test')
        self.assertFalse(R.verify_entry({'citation':'官方测试手册','source':'official_manual','verified':True})[0])

if __name__=='__main__':unittest.main()
