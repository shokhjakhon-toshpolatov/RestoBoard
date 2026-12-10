import { FOOD_KINDS, FoodIcon } from '../../shop/icons'
import { foodFor } from '../../shop/kit'
import { useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowDown, ArrowUp, ChevronDown, ImagePlus, Pencil, Plus, Tags, Trash2, Upload } from 'lucide-react'
import { Admin } from '../../api'
import type { AdminMenuItem, Category, RecipeLine, Translations } from '../../api'
import { Button, DataTable, DishPlaceholder, Drawer, Field, IconButton, Modal, NumberInput, Pill, Select, Skeleton, Switch, useToast } from '../../components/ui'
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
  const fileRef = useRef<HTMLInputElement>(null)
  const [uploading, setUploading] = useState(false)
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
  const pickPhoto = async (file?: File) => {
    if (!file) return
    setUploading(true)
    try { const r = await Admin.uploadImage(file); set('image_url', r.url) } catch (e) { toast((e as Error).message, 'error') } finally { setUploading(false); if (fileRef.current) fileRef.current.value = '' }
  }
  const upd = (i: number, p: Partial<RecipeLine>) => setRecipe(r => r.map((x, j) => j === i ? { ...x, ...p } : x))
  const cost = recipe.reduce((a, r) => a + r.qty * Number(ings.data?.find(x => x.id === r.ingredient_id)?.unit_cost ?? 0), 0)
  const price = Number(f.price) || 0
  const fc = price > 0 ? Math.round((cost / price) * 1000) / 10 : null
  const valid = f.name.trim() && Number(f.price) >= 0 && f.price !== '' && f.category_id !== ''
  return (
    <Drawer title={id ? t('menu:editDish', { name: item?.name_en ?? item?.name }) : t('menu:newDish')} onClose={onClose}
      footer={<><Button onClick={onClose}>{t('common:actions.cancel')}</Button><Button variant="primary" disabled={!valid || save.isPending} onClick={() => save.mutate()}>{save.isPending ? t('common:actions.saving') : t('common:actions.save')}</Button></>}>
      <div className="photo-field">
        {f.image_url ? <img src={f.image_url} alt="" /> : <div className="photo-empty"><ImagePlus />{t('menu:photo.none')}</div>}
        <div className="row">
          <Button size="sm" disabled={uploading} onClick={() => fileRef.current?.click()}><Upload />{uploading ? t('menu:photo.uploading') : f.image_url ? t('menu:photo.replace') : t('menu:photo.upload')}</Button>
          {f.image_url && <Button size="sm" variant="ghost" disabled={uploading} onClick={() => set('image_url', '')}>{t('menu:photo.remove')}</Button>}
          <span className="hint">{t('menu:photo.hint')}</span>
        </div>
        <input ref={fileRef} type="file" hidden accept="image/jpeg,image/png,image/webp,image/gif" aria-label={t('menu:photo.upload')} onChange={e => void pickPhoto(e.target.files?.[0])} />
      </div>
      <TranslationFields keys={['name', 'description']} en={f} onEn={(k, v) => set(k, v)} tr={tr} onTr={(l, k, v) => setTr(x => ({ ...x, [l]: { ...x[l], [k]: v } }))} />
      <div className="form-grid">
        <Field label={t('menu:f.price', { cur: t('common:currency') })}><NumberInput min={0} step={500} value={f.price} onChange={v => set('price', v)} /></Field>
        <Field label={t('menu:f.category')}><Select searchable="auto" placeholder={t('common:actions.none')} value={f.category_id} onChange={v => set('category_id', v)} options={[{ value: '', label: t('common:actions.none') }, ...(cats.data ?? []).map(c => ({ value: String(c.id), label: c.name }))]} /></Field>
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

type CatRow = { key: string; id: number | null; en: string; tr: Translations; station: string; icon: string }
const STATIONS = ['hot', 'cold', 'bar']

function CategoriesDrawer({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient(); const toast = useToast()
  const cats = useQuery({ queryKey: ['admin-cats'], queryFn: Admin.categories })
  const menu = useQuery({ queryKey: ['admin-menu'], queryFn: Admin.menu })
  const [rows, setRows] = useState<CatRow[] | null>(null)
  const [del, setDel] = useState<CatRow | null>(null)
  const [open, setOpen] = useState<string | null>(null)       // one category expanded at a time
  useEffect(() => { if (cats.data && !rows) setRows(cats.data.map((c: Category) => ({ key: `c${c.id}`, id: c.id, en: c.name_en ?? c.name, tr: c.translations ?? {}, station: c.station ?? '', icon: c.icon ?? '' }))) }, [cats.data, rows])
  const dishes = (r: CatRow) => (r.id == null ? 0 : (menu.data ?? []).filter(i => i.category_id === r.id).length)
  const patch = (key: string, p: Partial<CatRow>) => setRows(x => x && x.map(r => r.key === key ? { ...r, ...p } : r))
  const move = (i: number, d: -1 | 1) => setRows(x => { if (!x) return x; const n = [...x]; [n[i], n[i + 1 * d]] = [n[i + 1 * d], n[i]]; return n })
  const refresh = () => { void qc.invalidateQueries({ queryKey: ['admin-cats'] }); void qc.invalidateQueries({ queryKey: ['menu'] }) }
  const save = useMutation({
    mutationFn: async () => {
      for (const [i, r] of (rows ?? []).entries()) {
        const body = { name: r.en.trim(), sort_order: i, station: r.station || null, icon: r.icon || null, translations: cleanTranslations(r.tr) }
        if (r.id == null) await Admin.createCategory(body); else await Admin.saveCategory(r.id, body)
      }
    },
    onSuccess: () => { toast(t('menu:categories.saved')); refresh(); onClose() },
    onError: (e: Error) => { toast(e.message, 'error'); refresh() },
  })
  const remove = useMutation({
    mutationFn: (r: CatRow) => Admin.deleteCategory(r.id!),
    onSuccess: (_, r) => { toast(t('menu:categories.deleted')); setRows(x => x && x.filter(y => y.key !== r.key)); setDel(null); refresh() },
    onError: (e: Error) => { toast(e.message, 'error'); setDel(null) },
  })
  const bad = !rows || rows.some(r => !r.en.trim())
  return (
    <Drawer title={t('menu:categories.title')} onClose={onClose} footer={<><Button onClick={onClose}>{t('common:actions.cancel')}</Button><Button variant="primary" disabled={bad || save.isPending} onClick={() => save.mutate()}>{save.isPending ? t('common:actions.saving') : t('common:actions.save')}</Button></>}>
      <p className="hint">{t('menu:categories.hint')}</p>
      {!rows && <Skeleton h={120} />}
      {rows && rows.length === 0 && <p className="hint">{t('menu:categories.none')}</p>}
      {rows?.map((r, i) => {
        const n = dishes(r)
        const stations = r.station && !STATIONS.includes(r.station) ? [...STATIONS, r.station] : STATIONS
        const isOpen = open === r.key || !r.en.trim()
        const other = [r.tr.uz?.name, r.tr.ru?.name].filter(Boolean).join(' · ')
        return (
          <div className={`cat-row${isOpen ? ' open' : ''}`} key={r.key}>
            <div className="cat-line">
              <button type="button" className="cat-sum" onClick={() => setOpen(isOpen ? null : r.key)} aria-expanded={isOpen}>
                <span className="cat-ic"><FoodIcon kind={(r.icon || foodFor(r.en)) as never} /></span>
                <span className="cat-names"><b>{r.en.trim() || t('menu:categories.newName')}</b>{other && <small>{other}</small>}</span>
                <span className="cat-meta">
                  {r.station && <Pill plain>{t(`ops:kitchen.${r.station}`, { defaultValue: r.station })}</Pill>}
                  <span className="faint">{t('menu:categories.dishCount', { count: n })}</span>
                </span>
              </button>
              <IconButton className="sm flat" disabled={i === 0} onClick={() => move(i, -1)} aria-label={t('menu:categories.up')}><ArrowUp /></IconButton>
              <IconButton className="sm flat" disabled={i === rows.length - 1} onClick={() => move(i, 1)} aria-label={t('menu:categories.down')}><ArrowDown /></IconButton>
              <IconButton className="sm flat" onClick={() => setOpen(isOpen ? null : r.key)} aria-label={t('menu:categories.edit')} title={t('menu:categories.edit')}>{isOpen ? <ChevronDown /> : <Pencil />}</IconButton>
              <IconButton className="sm flat" disabled={n > 0} title={n > 0 ? t('menu:categories.hasDishes') : undefined} onClick={() => (r.id == null ? setRows(x => x && x.filter(y => y.key !== r.key)) : setDel(r))} aria-label={t('menu:categories.remove')}><Trash2 /></IconButton>
            </div>
            {isOpen && <div className="cat-edit">
              <TranslationFields keys={['name']} en={{ name: r.en }} onEn={(_, v) => patch(r.key, { en: v })} tr={r.tr} onTr={(l, k, v) => patch(r.key, { tr: { ...r.tr, [l]: { ...r.tr[l], [k]: v } } })} />
              <Field label={t('menu:categories.station')} hint={t('menu:categories.stationHint')}>
                <Select value={r.station} onChange={v => patch(r.key, { station: v })} options={[{ value: '', label: t('menu:categories.noStation') }, ...stations.map(s => ({ value: s, label: t(`ops:kitchen.${s}`, { defaultValue: s }) }))]} />
              </Field>
              <Field label={t('menu:categories.icon')} hint={t('menu:categories.iconHint')}>
                <div className="icon-pick" role="radiogroup" aria-label={t('menu:categories.icon')}>
                  <button type="button" role="radio" aria-checked={!r.icon} className={!r.icon ? 'on' : ''} onClick={() => patch(r.key, { icon: '' })} title={t('menu:categories.iconAuto')}>
                    <FoodIcon kind={foodFor(r.en)} /><small>{t('menu:categories.iconAuto')}</small>
                  </button>
                  {FOOD_KINDS.map(k => <button key={k} type="button" role="radio" aria-checked={r.icon === k} aria-label={k} className={r.icon === k ? 'on' : ''} onClick={() => patch(r.key, { icon: k })}><FoodIcon kind={k} /></button>)}
                </div>
              </Field>
            </div>}
          </div>
        )
      })}
      <Button onClick={() => { const key = `n${Date.now()}`; setRows(x => [...(x ?? []), { key, id: null, en: '', tr: {}, station: '', icon: '' }]); setOpen(key) }}><Plus />{t('menu:categories.add')}</Button>
      {del && (
        <Modal title={t('menu:categories.delTitle', { name: del.en })} onClose={() => setDel(null)} footer={<><Button onClick={() => setDel(null)}>{t('common:actions.keep')}</Button><Button variant="danger" disabled={remove.isPending} onClick={() => remove.mutate(del)}>{t('common:actions.delete')}</Button></>}>
          <p>{t('menu:categories.delBody')}</p>
        </Modal>
      )}
    </Drawer>
  )
}

export default function MenuPage() {
  usePageTitle(t('menu:title'))
  const [catsOpen, setCatsOpen] = useState(false)
  const q = useQuery({ queryKey: ['admin-menu'], queryFn: Admin.menu })
  const cats = useQuery({ queryKey: ['admin-cats'], queryFn: Admin.categories })
  const [edit, setEdit] = useState<Partial<AdminMenuItem> | null>(null)
  const [del, setDel] = useState<AdminMenuItem | null>(null)
  const qc = useQueryClient(); const toast = useToast()
  const refresh = () => { void qc.invalidateQueries({ queryKey: ['admin-menu'] }); void qc.invalidateQueries({ queryKey: ['menu'] }) }
  const toggle = useMutation({
    mutationFn: (v: { item: AdminMenuItem; active: boolean }) => Admin.setMenuActive(v.item.id, v.active),
    onSuccess: (_, v) => { toast(t(v.active ? 'menu:nowShown' : 'menu:nowHidden', { name: v.item.name })); refresh() },
    onError: (e: Error) => { toast(e.message, 'error'); refresh() },
  })
  const remove = useMutation({
    mutationFn: (id: number) => Admin.deleteMenu(id),
    onSuccess: () => { toast(t('menu:del.done')); setDel(null); refresh() },
    onError: (e: Error) => { toast(e.message, 'error'); setDel(null) },
  })
  const catName = (i: AdminMenuItem) => cats.data?.find(c => c.id === i.category_id)?.name ?? ''
  return (
    <>
      <DataTable<AdminMenuItem> primary={<><Button onClick={() => setCatsOpen(true)}><Tags />{t('menu:categories.btn')}</Button><Button variant="primary" onClick={() => setEdit({})}><Plus />{t('menu:newDish')}</Button></>} rows={q.data} loading={q.isLoading} error={q.error} onRetry={() => void q.refetch()} rowKey={i => i.id} onRowClick={setEdit} empty={t('menu:none')}
        search={i => `${i.name} ${catName(i)}`}
        filters={[{ label: t('menu:filter.onMenu'), test: i => i.active && i.available_portions > 0 }, { label: t('menu:filter.soldOut'), test: i => i.active && i.available_portions <= 0 }, { label: t('menu:filter.hidden'), test: i => !i.active }]}
        kebab={i => [{ label: t('menu:editKebab'), onClick: () => setEdit(i) }, { label: t('menu:del.kebab'), danger: true, onClick: () => setDel(i) }]}
        columns={[
          { key: 'n', header: t('menu:col.dish'), sort: i => i.name, render: i => <div className="cell-dish">{i.image_url ? <img className="photo-thumb" src={i.image_url} alt="" loading="lazy" /> : <DishPlaceholder />}<div><b>{i.name}</b><DishTags dietary={i.dietary} allergens={i.allergens} max={3} /></div></div> },
          { key: 'c', header: t('menu:col.category'), sort: catName, render: i => catName(i) || <span className="faint">-</span> },
          { key: 'p', header: t('menu:col.price'), num: true, sort: i => Number(i.price), render: i => money(i.price) },
          { key: 'co', header: t('menu:col.cost'), num: true, sort: i => Number(i.cost ?? 0), render: i => i.cost != null ? money(i.cost) : <span className="faint">-</span> },
          { key: 'mg', header: t('menu:col.margin'), num: true, sort: i => Number(i.margin ?? 0), render: i => i.margin != null ? money(i.margin) : <span className="faint">-</span> },
          { key: 'fc', header: t('menu:col.foodCost'), num: true, sort: i => Number(i.food_cost_pct ?? 0), render: i => i.food_cost_pct != null ? <Pill tone={foodCostTone(i.food_cost_pct)} plain>{i.food_cost_pct}%</Pill> : <span className="faint">-</span> },
          { key: 'a', header: t('menu:col.portions'), num: true, sort: i => i.available_portions, render: i => i.available_portions ?? '-' },
          { key: 'v', header: t('menu:col.shown'), render: i => <span onClick={e => e.stopPropagation()}><Switch checked={i.active} disabled={toggle.isPending} aria-label={t('menu:col.shownAria', { name: i.name })} onChange={v => toggle.mutate({ item: i, active: v })} /></span> },
          { key: 's', header: t('menu:col.status'), render: i => !i.active ? <Pill>{t('menu:statusHidden')}</Pill> : i.available_portions <= 0 ? <Pill tone="red">{t('menu:statusSold')}</Pill> : <Pill tone="green">{t('menu:statusOn')}</Pill> },
        ]} />
      {edit && <Editor item={edit} onClose={() => setEdit(null)} />}
      {del && (
        <Modal title={t('menu:del.title', { name: del.name })} onClose={() => setDel(null)} footer={<><Button onClick={() => setDel(null)}>{t('common:actions.keep')}</Button><Button variant="danger" disabled={remove.isPending} onClick={() => remove.mutate(del.id)}>{t('common:actions.delete')}</Button></>}>
          <p>{t('menu:del.body')}</p>
        </Modal>
      )}
      {catsOpen && <CategoriesDrawer onClose={() => setCatsOpen(false)} />}
    </>
  )
}
