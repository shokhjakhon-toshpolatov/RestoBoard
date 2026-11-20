import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, Tags, Trash2 } from 'lucide-react'
import { Admin } from '../../api'
import type { AdminMenuItem, Category, RecipeLine, Translations } from '../../api'
import { Button, DataTable, DishPlaceholder, Drawer, Field, IconButton, Input, PageHeader, NumberInput, Pill, Select, Skeleton, useToast } from '../../components/ui'
import { foodCostTone, money } from '../../lib/format'
import { ALLERGENS, DIETARY, DishTags, MultiChips } from '../../components/ops/tags'
import { t, usePageTitle } from '../../i18n'
import TranslationFields, { cleanTranslations } from '../../i18n/TranslationFields'

function Editor({ item, onClose }: { item: Partial<AdminMenuItem> | null; onClose: () => void }) {
  const qc = useQueryClient(); const toast = useToast()
  const cats = useQuery({ queryKey: ['admin-cats'], queryFn: Admin.categories })
  const ings = useQuery({ queryKey: ['admin-ings'], queryFn: Admin.ingredients })
  const [f, setF] = useState({ name: '', description: '', price: '', category_id: '', image_url: '', active: true })
  const [tags, setTags] = useState<{ allergens: string[]; dietary: string[]; prep: string }>({ allergens: [], dietary: [], prep: '10' })
  const [recipe, setRecipe] = useState<RecipeLine[]>([])
  const [tr, setTr] = useState<Translations>({})
  const id = item?.id ?? null
  const rq = useQuery({ queryKey: ['recipe', id], queryFn: () => Admin.recipe(id!), enabled: !!id && !item?.recipe })
  useEffect(() => {
    if (!item) return
    setTr(item.translations ?? {})
    setF({ name: item.name_en ?? item.name ?? '', description: item.description_en ?? item.description ?? '', price: item.price != null ? String(item.price) : '', category_id: item.category_id != null ? String(item.category_id) : '', image_url: item.image_url ?? '', active: item.active ?? true })
    setTags({ allergens: item.allergens ?? [], dietary: item.dietary ?? [], prep: String(item.prep_minutes ?? 10) })
    if (item.recipe) setRecipe(item.recipe)
  }, [item])
  useEffect(() => { if (rq.data) setRecipe(rq.data.map(r => ({ ingredient_id: r.ingredient_id, qty: Number(r.qty) }))) }, [rq.data])

  const save = useMutation({
    mutationFn: async () => {
      const body = { name: f.name.trim(), description: f.description || null, price: Number(f.price), category_id: f.category_id ? Number(f.category_id) : null, image_url: f.image_url || null, active: f.active, translations: cleanTranslations(tr), allergens: tags.allergens, dietary: tags.dietary, prep_minutes: Math.min(240, Math.max(1, Number(tags.prep) || 10)) }
      const saved = await Admin.saveMenu(id, body)
      await Admin.saveRecipe(id ?? saved.id, recipe.filter(r => r.ingredient_id && r.qty > 0))
    },
    onSuccess: () => { toast(t('menu:saved')); void qc.invalidateQueries({ queryKey: ['admin-menu'] }); void qc.invalidateQueries({ queryKey: ['menu'] }); onClose() },
    onError: (e: Error) => toast(e.message, 'error'),
  })
  const set = (k: string, v: string | boolean) => setF(x => ({ ...x, [k]: v }))
  const upd = (i: number, p: Partial<RecipeLine>) => setRecipe(r => r.map((x, j) => j === i ? { ...x, ...p } : x))
  const cost = recipe.reduce((a, r) => a + r.qty * Number(ings.data?.find(x => x.id === r.ingredient_id)?.unit_cost ?? 0), 0)
  const price = Number(f.price) || 0
  const fc = price > 0 ? Math.round((cost / price) * 1000) / 10 : null
  const valid = f.name.trim() && Number(f.price) >= 0 && f.price !== ''
  return (
    <Drawer title={id ? t('menu:editDish', { name: item?.name_en ?? item?.name }) : t('menu:newDish')} onClose={onClose}
      footer={<><Button onClick={onClose}>{t('common:actions.cancel')}</Button><Button variant="primary" disabled={!valid || save.isPending} onClick={() => save.mutate()}>{save.isPending ? t('common:actions.saving') : t('common:actions.save')}</Button></>}>
      {f.image_url && <img src={f.image_url} alt="" style={{ width: '100%', height: 160, objectFit: 'cover', borderRadius: 12 }} />}
      <TranslationFields keys={['name', 'description']} en={f} onEn={(k, v) => set(k, v)} tr={tr} onTr={(l, k, v) => setTr(x => ({ ...x, [l]: { ...x[l], [k]: v } }))} />
      <div className="form-grid">
        <Field label={t('menu:f.price', { cur: t('common:currency') })}><NumberInput min={0} step={500} value={f.price} onChange={v => set('price', v)} /></Field>
        <Field label={t('menu:f.category')}><Select searchable="auto" placeholder={t('common:actions.none')} value={f.category_id} onChange={v => set('category_id', v)} options={[{ value: '', label: t('common:actions.none') }, ...(cats.data ?? []).map(c => ({ value: String(c.id), label: c.name }))]} /></Field>
        <Field label={t('menu:f.image')}><Input value={f.image_url} onChange={e => set('image_url', e.target.value)} placeholder="/img/dishes/..." /></Field>
        <Field label={t('menu:f.visibility')}><Select value={f.active ? '1' : '0'} onChange={v => set('active', v === '1')} options={[{ value: '1', label: t('menu:f.shown') }, { value: '0', label: t('menu:f.hiddenOpt') }]} /></Field>
      </div>
      <Field label={t('menu:f.prep')} hint={t('menu:f.prepHint')}><NumberInput min={1} max={240} step={1} value={tags.prep} onChange={v => setTags(t => ({ ...t, prep: v }))} /></Field>
      <div className="field"><span className="lbl">{t('common:tags.dietary')}</span><MultiChips tone="diet" aria-label={t('common:tags.dietary')} options={DIETARY} value={tags.dietary} onChange={v => setTags(t => ({ ...t, dietary: v }))} /></div>
      <div className="field"><span className="lbl">{t('common:tags.allergens')}</span><MultiChips tone="alg" aria-label={t('common:tags.allergens')} options={ALLERGENS} value={tags.allergens} onChange={v => setTags(t => ({ ...t, allergens: v }))} /></div>
      <div className="cost-box">
        <div><span>{t('menu:cost.plate')}</span><b>{money(cost)}</b></div>
        <div><span>{t('menu:cost.margin')}</span><b>{money(price - cost)}</b></div>
        <div><span>{t('menu:cost.foodCost')}</span><b><Pill tone={foodCostTone(fc)} plain>{fc == null ? '-' : `${fc}%`}</Pill></b></div>
      </div>
      <div>
        <div className="row" style={{ marginBottom: 10 }}><b style={{ fontSize: 15 }}>{t('menu:recipe.title')}</b><span className="spacer" /><Button size="sm" onClick={() => setRecipe(r => [...r, { ingredient_id: 0, qty: 0 }])}><Plus />{t('menu:recipe.add')}</Button></div>
        {rq.isLoading && <Skeleton h={40} />}
        {!recipe.length && !rq.isLoading && <p className="hint">{t('menu:recipe.none')}</p>}
        <div className="stack" style={{ gap: 8 }}>
          {recipe.map((r, i) => {
            const u = ings.data?.find(x => x.id === r.ingredient_id)?.unit
            return (
              <div key={i} className="recipe-row">
                <Select searchable="auto" placeholder={t('menu:recipe.choose')} value={r.ingredient_id ? String(r.ingredient_id) : ''} onChange={v => upd(i, { ingredient_id: Number(v) })} aria-label={t('menu:recipe.ingredient')} options={(ings.data ?? []).map(x => ({ value: String(x.id), label: x.name }))} />
                <NumberInput min={0} step={1} value={r.qty || ''} onChange={v => upd(i, { qty: Number(v) })} placeholder={u ? t(`common:units.${u}`, { defaultValue: u }) : t('menu:recipe.qtyPh')} aria-label={t('menu:recipe.qty')} />
                <IconButton className="sm flat" onClick={() => setRecipe(x => x.filter((_, j) => j !== i))} aria-label={t('menu:recipe.remove')}><Trash2 /></IconButton>
              </div>
            )
          })}
        </div>
      </div>
    </Drawer>
  )
}

function CategoriesDrawer({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient(); const toast = useToast()
  const cats = useQuery({ queryKey: ['admin-cats'], queryFn: Admin.categories })
  const [state, setState] = useState<Record<number, { en: string; tr: Translations }>>({})
  useEffect(() => { if (cats.data) setState(Object.fromEntries(cats.data.map((c: Category) => [c.id, { en: c.name_en ?? c.name, tr: c.translations ?? {} }]))) }, [cats.data])
  const save = useMutation({
    mutationFn: async () => { for (const c of cats.data ?? []) { const s = state[c.id]; if (s) await Admin.saveCategory(c.id, { name: s.en.trim() || c.name_en || c.name, sort_order: c.sort_order, station: c.station, translations: cleanTranslations(s.tr) }) } },
    onSuccess: () => { toast(t('menu:categories.saved')); void qc.invalidateQueries({ queryKey: ['admin-cats'] }); void qc.invalidateQueries({ queryKey: ['menu'] }); onClose() },
    onError: (e: Error) => toast(e.message, 'error'),
  })
  return (
    <Drawer title={t('menu:categories.title')} onClose={onClose} footer={<><Button onClick={onClose}>{t('common:actions.cancel')}</Button><Button variant="primary" disabled={save.isPending} onClick={() => save.mutate()}>{save.isPending ? t('common:actions.saving') : t('common:actions.save')}</Button></>}>
      <p className="hint">{t('menu:categories.hint')}</p>
      {(cats.data ?? []).map((c: Category) => state[c.id] && (
        <TranslationFields key={c.id} keys={['name']} en={{ name: state[c.id].en }} onEn={(_, v) => setState(x => ({ ...x, [c.id]: { ...x[c.id], en: v } }))} tr={state[c.id].tr}
          onTr={(l, k, v) => setState(x => ({ ...x, [c.id]: { ...x[c.id], tr: { ...x[c.id].tr, [l]: { ...x[c.id].tr[l], [k]: v } } } }))} />
      ))}
    </Drawer>
  )
}

export default function MenuPage() {
  usePageTitle(t('menu:title'))
  const [catsOpen, setCatsOpen] = useState(false)
  const q = useQuery({ queryKey: ['admin-menu'], queryFn: Admin.menu })
  const cats = useQuery({ queryKey: ['admin-cats'], queryFn: Admin.categories })
  const [edit, setEdit] = useState<Partial<AdminMenuItem> | null>(null)
  const catName = (i: AdminMenuItem) => cats.data?.find(c => c.id === i.category_id)?.name ?? ''
  return (
    <>
      <PageHeader title={t('menu:title')}><Button onClick={() => setCatsOpen(true)}><Tags />{t('menu:categories.btn')}</Button><Button variant="primary" onClick={() => setEdit({})}><Plus />{t('menu:newDish')}</Button></PageHeader>
      <DataTable<AdminMenuItem> title={t('menu:dishes')} rows={q.data} loading={q.isLoading} error={q.error} onRetry={() => void q.refetch()} rowKey={i => i.id} onRowClick={setEdit} empty={t('menu:none')}
        search={i => `${i.name} ${catName(i)}`} checkboxes
        filters={[{ label: t('menu:filter.onMenu'), test: i => i.active && i.available_portions > 0 }, { label: t('menu:filter.soldOut'), test: i => i.active && i.available_portions <= 0 }, { label: t('menu:filter.hidden'), test: i => !i.active }]}
        kebab={i => [{ label: t('menu:editKebab'), onClick: () => setEdit(i) }]}
        columns={[
          { key: 'n', header: t('menu:col.dish'), sort: i => i.name, render: i => <div className="cell-dish">{i.image_url ? <img className="photo-thumb" src={i.image_url} alt="" loading="lazy" /> : <DishPlaceholder />}<div><b>{i.name}</b><DishTags dietary={i.dietary} allergens={i.allergens} max={3} /></div></div> },
          { key: 'c', header: t('menu:col.category'), sort: catName, render: i => catName(i) || <span className="faint">-</span> },
          { key: 'p', header: t('menu:col.price'), num: true, sort: i => Number(i.price), render: i => money(i.price) },
          { key: 'co', header: t('menu:col.cost'), num: true, sort: i => Number(i.cost ?? 0), render: i => i.cost != null ? money(i.cost) : <span className="faint">-</span> },
          { key: 'mg', header: t('menu:col.margin'), num: true, sort: i => Number(i.margin ?? 0), render: i => i.margin != null ? money(i.margin) : <span className="faint">-</span> },
          { key: 'fc', header: t('menu:col.foodCost'), num: true, sort: i => Number(i.food_cost_pct ?? 0), render: i => i.food_cost_pct != null ? <Pill tone={foodCostTone(i.food_cost_pct)} plain>{i.food_cost_pct}%</Pill> : <span className="faint">-</span> },
          { key: 'a', header: t('menu:col.portions'), num: true, sort: i => i.available_portions, render: i => i.available_portions ?? '-' },
          { key: 's', header: t('menu:col.status'), render: i => !i.active ? <Pill>{t('menu:statusHidden')}</Pill> : i.available_portions <= 0 ? <Pill tone="red">{t('menu:statusSold')}</Pill> : <Pill tone="green">{t('menu:statusOn')}</Pill> },
        ]} />
      {edit && <Editor item={edit} onClose={() => setEdit(null)} />}
      {catsOpen && <CategoriesDrawer onClose={() => setCatsOpen(false)} />}
    </>
  )
}
