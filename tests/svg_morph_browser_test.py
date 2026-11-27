"""One actual-browser lifecycle regression for shared SVG morphing."""
import os
from pathlib import Path
import unittest

ASSETS = Path(__file__).resolve().parents[1]/'agent/数学建模解答助手/skills/mm-2-Web动画实现规范/assets/whole-problem'


@unittest.skipUnless(os.environ.get('S2_RUN_BROWSER_TESTS') == '1', 'Requires local Playwright and browser')
class SvgMorphBrowserTest(unittest.TestCase):
    def test_identity_interruption_entry_exit_and_reduced_motion(self):
        from playwright.sync_api import sync_playwright
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True, executable_path=os.environ.get('S2_BROWSER_EXECUTABLE'))
            try:
                for mode in ('no-preference','reduce'):
                    with self.subTest(mode=mode):
                        context = browser.new_context(reduced_motion=mode)
                        page = context.new_page()
                        page.set_content('<svg width="500" height="100"></svg>')
                        page.add_script_tag(path=str(ASSETS/'vendor/morphdom-2.7.4.min.js'))
                        page.add_script_tag(path=str(ASSETS/'runtime/svg-morph.js'))
                        page.evaluate('''() => {
                          window.root=document.querySelector('svg');window.hits=0;
                          S2Svg.update(root,'<circle id="cursor" cx="0" cy="50" r="10"/>');
                          window.saved=document.querySelector('#cursor');saved.addEventListener('click',()=>hits++);
                          S2Svg.update(root,'<circle id="cursor" cx="100" cy="50" r="10"/>',{duration:800});
                        }''')
                        if mode == 'no-preference':
                            page.wait_for_function("Number(saved.getAttribute('cx'))>0 && Number(saved.getAttribute('cx'))<100")
                        else:
                            self.assertEqual(page.locator('#cursor').get_attribute('cx'),'100')
                        interrupted = page.evaluate('''() => {
                          const before=saved.getAttribute('cx');
                          S2Svg.update(root,'<circle id="cursor" cx="200" cy="50" r="10"/>',{duration:400});
                          return {before,after:saved.getAttribute('cx'),same:saved===document.querySelector('#cursor')};
                        }''')
                        self.assertTrue(interrupted['same'])
                        if mode == 'no-preference':
                            self.assertEqual(interrupted['before'],interrupted['after'])
                        page.wait_for_function("saved.getAttribute('cx')==='200'")
                        page.locator('#cursor').dispatch_event('click')
                        self.assertEqual(page.evaluate('hits'),1)
                        page.evaluate('''() => {
                          S2Svg.update(root,'<circle id="cursor" cx="200" cy="50" r="10" transform="translate(0,0)"/>',{animate:false});
                          S2Svg.update(root,'<circle id="cursor" cx="200" cy="50" r="10" transform="translate(100,0)"/>',{duration:400});
                        }''')
                        if mode == 'no-preference':
                            page.wait_for_function("saved.getAttribute('transform')!=='translate(0,0)' && saved.getAttribute('transform')!=='translate(100,0)'")
                        page.wait_for_function("saved.getAttribute('transform')==='translate(100,0)'")
                        page.evaluate('''() => {
                          S2Svg.update(root,'<circle id="cursor" cx="200" cy="50" r="10"/><rect id="extra" width="10" height="10"/>');
                          window.extra=document.querySelector('#extra');
                          window.enterAnimated=extra.getAnimations().length>0;
                          S2Svg.update(root,'<circle id="cursor" cx="200" cy="50" r="10"/>');
                        }''')
                        self.assertEqual(page.evaluate('enterAnimated'),mode=='no-preference')
                        self.assertEqual(page.evaluate('extra.isConnected'),mode=='no-preference')
                        page.wait_for_function('!extra.isConnected')
                        self.assertTrue(page.evaluate("saved===document.querySelector('#cursor')"))
                        context.close()
            finally:
                browser.close()


if __name__ == '__main__':
    unittest.main()
