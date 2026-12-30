import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';

const harness = 'http://127.0.0.1:4174/e2e/harness/app-theme.html';
const routes = [
  ['/','Mesa de prioridades'], ['/feed','Feed'], ['/chat','Chat'], ['/agentes','Agentes'],
  ['/whiteboard','Whiteboard'], ['/specs','Especificações'], ['/projetos','Projetos'],
  ['/execucoes','Mission Control'], ['/aprovacoes','Aprovações'], ['/conhecimento','Biblioteca'],
  ['/configuracoes','Configurações gerais'], ['/sessao','Sessão e Space'], ['/orcamento','Orçamento'],
  ['/nao-existe','Página não encontrada'],
] as const;
const blocked = [
  ['unavailable','Sessão ainda indisponível'], ['unauthenticated','Você não está autenticado'],
  ['authorization-pending','Autorização pendente'], ['authorization-denied','Acesso não autorizado'],
  ['error','Não foi possível verificar a sessão'],
] as const;
const main = (page: Page) => page.getByRole('main');
function url(mode: string, path: string, session = 'authorized', runs = 'ready') {
  return harness+'?theme='+mode+'&session='+session+'&runs='+runs+'#'+path;
}
async function widths(page: Page) {
  const original=page.viewportSize();
  for (const width of [280,360,700,1040,1440]) {
    await page.setViewportSize({width,height:900});
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  if (original) await page.setViewportSize(original);
}
async function contrast(locator: Locator, part: 'text'|'border'|'focus') {
  const ratio = await locator.evaluate((node, part) => {
    const rgb = (color: string) => (color.match(/[\d.]+/g) ?? []).slice(0,3).map(Number);
    const luminance = (values: number[]) => values.map(value => {
      const s=value/255; return s<=.04045?s/12.92:((s+.055)/1.055)**2.4;
    }).reduce((a,v,i)=>a+v*[.2126,.7152,.0722][i],0);
    const style=getComputedStyle(node);
    let bg: Element|null=part==='focus'?node.parentElement:node;
    while (bg && getComputedStyle(bg).backgroundColor==='rgba(0, 0, 0, 0)') bg=bg.parentElement;
    if (!bg) throw new Error('No opaque background');
    if (part==='focus' && Number.parseFloat(style.outlineWidth)<2) throw new Error('Missing focus outline');
    const a=luminance(rgb(part==='focus'?style.outlineColor:part==='border'?style.borderColor:style.color));
    const b=luminance(rgb(getComputedStyle(bg).backgroundColor));
    return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);
  },part);
  expect(ratio).toBeGreaterThanOrEqual(part==='text'?4.5:3);
}
async function keyboard(page: Page, locator: Locator) {
  await locator.focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(locator).toBeFocused();
  await contrast(locator,'focus');
}
async function screenshot(page: Page, testInfo: {outputPath(name:string):string}, name: string) {
  await page.screenshot({path:testInfo.outputPath(name+'.png'),fullPage:true});
}
for (const mode of ['light','dark','custom']) {
  test('AO028 C6–C8 all routes and fallback have one scoped visual foundation: '+mode, async ({page},testInfo) => {
    test.setTimeout(90000);
    const effects: string[]=[];
    page.on('request',r=>{if(r.method()!=='GET'||['xhr','fetch','eventsource','ping'].includes(r.resourceType()))effects.push(r.resourceType());});
    await page.goto(url(mode,'/'));
    for (const [path,title] of routes) {
      await page.goto(url(mode,path));
      const heading=main(page).getByRole('heading',{level:1,name:title,exact:true});
      await expect(heading).toBeVisible();
      await expect(page).toHaveTitle(title+' | Agent Office');
      await expect(page.locator('.ao-ui').first()).toHaveAttribute('data-ao-theme',mode==='dark'?'dark':'light');
      await expect(page.locator('.panel,.badge,.run-row,.empty-state,.card-link')).toHaveCount(0);
      await contrast(heading,'text');
      for (const badge of await main(page).locator('.ao-ui-badge').all()) await contrast(badge,'text');
      await widths(page);
    }
    const home=main(page).getByRole('link',{name:'Voltar para Hoje'});
    await keyboard(page,home);
    await page.keyboard.press('Enter');
    await expect(main(page).getByRole('heading',{level:1,name:'Mesa de prioridades'})).toBeFocused();
    expect(effects).toEqual([]);
    expect(await page.evaluate(()=>[localStorage.length,sessionStorage.length,document.cookie])).toEqual([0,0,'']);
    await screenshot(page,testInfo,'all-routes-'+mode);
  });

  test('AO028 C1–C3 Mission and Feed ready/blocked states, genuine keyboard and contrast: '+mode, async ({page},testInfo) => {
    test.setTimeout(90000);
    await page.goto(url(mode,'/execucoes'));
    const summary=main(page).getByRole('region',{name:'Resumo da lista'});
    const list=main(page).getByRole('region',{name:'Lista de execuções'});
    const detail=main(page).getByRole('region',{name:'Detalhe da execução'});
    await expect(summary).toHaveClass(/ao-ui-panel/);
    await expect(summary.locator('dd')).toHaveText(['1','1','1','1','1']);
    await expect(detail).toHaveAttribute('aria-live','polite');
    const rows=list.getByRole('button');
    await expect(rows).toHaveCount(5);
    for (const row of await rows.all()) {
      await expect(row).toHaveClass(/ao-ui-button--selection/);
      await expect(row).toHaveAttribute('type','button');
      await expect(row).toHaveAttribute('aria-pressed','false');
      await contrast(row,'text');
      await contrast(row,'border');
      await contrast(row.locator('.ao-ui-badge'),'text');
    }
    const first=rows.first();
    await keyboard(page,first);
    await page.keyboard.press('Enter');
    await expect(first).toHaveAttribute('aria-pressed','true');
    await expect(detail).toContainText('Estado final');
    await expect(detail).toContainText('Tempo e custoNão medidos');
    await expect(detail.locator('ol li')).toHaveText([/Pesquisa.*Evidência fictícia A de pesquisa/,/Análise.*Evidência fictícia A de análise/]);
    await contrast(first,'text');
    await contrast(first,'border');
    await contrast(first,'focus');
    await widths(page);
    await screenshot(page,testInfo,'mission-'+mode);
    await page.keyboard.press('Space');
    await expect(first).toHaveAttribute('aria-pressed','false');
    await expect(detail).toContainText('Nenhuma execução selecionada');
    await page.goto(url(mode,'/feed'));
    const feed=main(page).getByRole('region',{name:'Resultados de execuções'});
    const card=feed.getByRole('article');
    await expect(card).toHaveCount(1);
    await expect(card).toHaveClass(/ao-ui-panel--subtle/);
    await expect(card.getByRole('heading',{level:3})).toHaveText('Execução fictícia 1');
    await expect(card.getByRole('list',{name:'Evidências'}).locator('li')).toHaveCount(2);
    for (const item of await card.locator('h3,.ao-ui-description,.ao-ui-badge,dt,dd,strong').all()) await contrast(item,'text');
    await expect(main(page).getByRole('button')).toHaveCount(0);
    const cta=feed.getByRole('link',{name:'Ver Mission Control'});
    await keyboard(page,cta);
    await widths(page);
    await screenshot(page,testInfo,'feed-'+mode);
    await page.keyboard.press('Enter');
    await expect(main(page).getByRole('heading',{level:1,name:'Mission Control'})).toBeFocused();
    for (const [state,title] of blocked) {
      for (const path of ['/execucoes','/feed']) {
        await page.goto(url(mode,path,state));
        await expect(main(page).getByRole('region',{name:title,exact:true})).toBeVisible();
        await expect(main(page).getByRole('article')).toHaveCount(0);
        await expect(main(page).getByRole('button')).toHaveCount(0);
        await expect(main(page).getByText(/Evidência fictícia/)).toHaveCount(0);
      }
    }
    for (const [state,missionTitle,feedTitle] of [
      ['unavailable','Execuções indisponíveis','Resultados indisponíveis'],
      ['mismatch','Execuções indisponíveis','Resultados indisponíveis'],
      ['empty','Nenhuma execução neste Space','Nenhuma execução neste Space'],
      ['error','Não foi possível carregar as execuções','Não foi possível carregar os resultados'],
    ] as const) {
      for (const [path,title] of [['/execucoes',missionTitle],['/feed',feedTitle]]) {
        await page.goto(url(mode,path,'authorized',state));
        await expect(main(page).getByRole('region',{name:title})).toHaveClass('ao-ui-empty');
        await expect(main(page).getByText(/Evidência fictícia/)).toHaveCount(0);
      }
    }
  });
}
for (const mode of ['light','dark','custom','warning-focus-collision']) {
  test('AO028 C4 demo has themed native controls, scope clearing and query reload: '+mode, async ({page},testInfo) => {
    await page.goto(harness+'?demo=1&theme='+mode+'&estado=authorized&execucoes=ready#/execucoes');
    const banner=page.getByRole('complementary',{name:'Modo demonstração'});
    const state=banner.getByRole('combobox',{name:'Estado'});
    const runs=banner.getByRole('combobox',{name:'Execuções'});
    for (const control of [state,runs]) {
      await expect(control).toHaveClass('ao-ui-select');
      await contrast(control,'text');
      await contrast(control,'border');
      await keyboard(page,control);
    }
    await contrast(banner.locator('p'),'text');
    await widths(page);
    await screenshot(page,testInfo,'demo-'+mode);
    const detail=main(page).getByRole('region',{name:'Detalhe da execução'});
    const row=main(page).getByRole('button',{name:/^Execução fictícia 1/});
    await row.click();
    await expect(detail).toContainText('Evidência fictícia A de pesquisa');
    await state.selectOption('authorized-second');
    await expect(detail).toContainText('Nenhuma execução selecionada');
    await expect(main(page).getByText(/Evidência fictícia A/)).toHaveCount(0);
    await row.click();
    await expect(detail).toContainText('Evidência fictícia B de pesquisa');
    await runs.selectOption('error');
    await expect(main(page).getByRole('region',{name:'Não foi possível carregar as execuções'})).toBeVisible();
    await runs.selectOption('ready');
    await expect(detail).toContainText('Nenhuma execução selecionada');
    await page.reload();
    await expect(state).toHaveValue('authorized-second');
    await expect(runs).toHaveValue('ready');
    await expect(detail).toContainText('Nenhuma execução selecionada');
    expect(decodeURIComponent(page.url())).not.toMatch(/demo-run|demo-a|demo-b|fictícia/);
    expect(await page.evaluate(()=>[localStorage.length,sessionStorage.length,document.cookie])).toEqual([0,0,'']);
  });
}
