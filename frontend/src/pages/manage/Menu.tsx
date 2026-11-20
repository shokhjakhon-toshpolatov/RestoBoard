import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, Trash2 } from 'lucide-react'
import { Admin } from '../../api'
import type { AdminMenuItem, RecipeLine } from '../../api'
import { Button, DataTable, DishPlaceholder, Drawer, Field, IconButton, Input, PageHeader, NumberInput, Pill, Select, Skeleton, Textarea, useToast } from '../../components/ui'
import { foodCostTone, money } from '../../lib/format'
import { ALLERGENS, DIETARY, DishTags, MultiChips } from '../../components/ops/tags'

function Editor({ item, onClose }: { item: Partial<AdminMenuItem> | null; onClose: () => void }) {
  const qc = useQueryClient(); const toast = useToast()
  const cats = useQuery({ queryKey: ['admin-cats'], queryFn: Admin.categories })
  const ings = useQuery({ queryKey: ['admin-ings'], queryFn: Admin.ingredients })
  const [f, setF] = useState({ name: '', description: '', price: '', category_id: '', image_url: '', active: true })
  const [tags, setTags] = useState<{ allergens: string[]; dietary: string[]; prep: string }>({ allergens: [], dietary: [], prep: '10' })
  const [recipe, setRecipe] = useState<RecipeLine[]>([])
  const id = item?.id ?? null
  const rq = useQuery({ queryKey: ['recipe', id], queryFn: () => Admin.recipe(id!), enabled: !!id && !item?.recipe })
  useEffect(() => {
    if (!item) return
    setF({ name: item.name ?? '', description: item.description ?? '', price: item.price != null ? String(item.price) : '', category_id: item.category_id != null ? String(item.category_id) : '', image_url: item.image_url ?? '', active: item.active ?? true })
    setTags({ allergens: item.allergens ?? [], dietary: item.dietary ?? [], prep: String(item.prep_minutes ?? 10) })
    if (item.recipe) setRecipe(item.recipe)
  }, [item])
  useEffect(() => { if (rq.data) setRecipe(rq.data.map(r => ({ ingredient_id: r.ingredient_id, qty: Number(r.qty) }))) }, [rq.data])

  const save = useMutation({
    mutationFn: async () => {
      const body = { name: f.name.trim(), description: f.description || null, price: Number(f.price), category_id: f.category_id ? Number(f.category_id) : null, image_url: f.image_url || null, active: f.active, allergens: tags.allergens, dietary: tags.dietary, prep_minutes: Math.min(240, Math.max(1, Number(tags.prep) || 10)) }
      const saved = await Admin.saveMenu(id, body)
      await Admin.saveRecipe(id ?? saved.id, recipe.filter(r => r.ingredient_id && r.qty > 0))
    },
    onSuccess: () => { toast('Dish saved'); void qc.invalidateQueries({ queryKey: ['admin-menu'] }); void qc.invalidateQueries({ queryKey: ['menu'] }); onClose() },
    onError: (e: Error) => toast(e.message, 'error'),
  })
  const set = (k: string, v: string | boolean) => setF(x => ({ ...x, [k]: v }))
  const upd = (i: number, p: Partial<RecipeLine>) => setRecipe(r => r.map((x, j) => j === i ? { ...x, ...p } : x))
  const cost = recipe.reduce((a, r) => a + r.qty * Number(ings.data?.find(x => x.id === r.ingredient_id)?.unit_cost ?? 0), 0)
  const price = Number(f.price) || 0
  const fc = price > 0 ? Math.round((cost / price) * 1000) / 10 : null
  const valid = f.name.trim() && Number(f.price) >= 0 && f.price !== ''
  return (
    <Drawer title={id ? `Edit ${item?.name}` : 'New dish'} onClose={onClose}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!valid || save.isPending} onClick={() => save.mutate()}>{save.isPending ? 'Saving' : 'Save'}</Button></>}>
      {f.image_url && <img src={f.image_url} alt="" style={{ width: '100%', height: 160, objectFit: 'cover', borderRadius: 12 }} />}
      <Field label="Name"><Input value={f.name} onChange={e => set('name', e.target.value)} /></Field>
      <Field label="Description"><Textarea value={f.description} onChange={e => set('description', e.target.value)} /></Field>
      <div className="form-grid">
        <Field label="Price (so'm)"><NumberInput min={0} step={500} value={f.price} onChange={v => set('price', v)} /></Field>
        <Field label="Category"><Select searchable="auto" placeholder="None" value={f.category_id} onChange={v => set('category_id', v)} options={[{ value: '', label: 'None' }, ...(cats.data ?? []).map(c => ({ value: String(c.id), label: c.name }))]} /></Field>
        <Field label="Image URL"><Input value={f.image_url} onChange={e => set('image_url', e.target.value)} placeholder="/img/dishes/..." /></Field>
        <Field label="Visibility"><Select value={f.active ? '1' : '0'} onChange={v => set('active', v === '1')} options={[{ value: '1', label: 'Shown on menu' }, { value: '0', label: 'Hidden' }]} /></Field>
      </div>
      <Field label="Prep time (minutes)" hint="Shown to guests as ~N min and used for ready-time estimates"><NumberInput min={1} max={240} step={1} value={tags.prep} onChange={v => setTags(t => ({ ...t, prep: v }))} /></Field>
      <div className="field"><span className="lbl">Dietary</span><MultiChips tone="diet" aria-label="Dietary" options={DIETARY} value={tags.dietary} onChange={v => setTags(t => ({ ...t, dietary: v }))} /></div>
      <div className="field"><span className="lbl">Allergens</span><MultiChips tone="alg" aria-label="Allergens" options={ALLERGENS} value={tags.allergens} onChange={v => setTags(t => ({ ...t, allergens: v }))} /></div>
      <div className="cost-box">
        <div><span>Plate cost</span><b>{money(cost)}</b></div>
        <div><span>Margin</span><b>{money(price - cost)}</b></div>
        <div><span>Food cost</span><b><Pill tone={foodCostTone(fc)} plain>{fc == null ? '-' : `${fc}%`}</Pill></b></div>
      </div>
      <div>
        <div className="row" style={{ marginBottom: 10 }}><b style={{ fontSize: 15 }}>Recipe, per portion</b><span className="spacer" /><Button size="sm" onClick={() => setRecipe(r => [...r, { ingredient_id: 0, qty: 0 }])}><Plus />Ingredient</Button></div>
        {rq.isLoading && <Skeleton h={40} />}
        {!recipe.length && !rq.isLoading && <p className="hint">No ingredients. Without a recipe this dish never uses stock.</p>}
        <div className="stack" style={{ gap: 8 }}>
          {recipe.map((r, i) => {
            const u = ings.data?.find(x => x.id === r.ingredient_id)?.unit
            return (
              <div key={i} className="recipe-row">
                <Select searchable="auto" placeholder="Choose ingredient" value={r.ingredient_id ? String(r.ingredient_id) : ''} onChange={v => upd(i, { ingredient_id: Number(v) })} aria-label="Ingredient" options={(ings.data ?? []).map(x => ({ value: String(x.id), label: x.name }))} />
                <NumberInput min={0} step={1} value={r.qty || ''} onChange={v => upd(i, { qty: Number(v) })} placeholder={u ?? 'qty'} aria-label="Quantity" />
                <IconButton className="sm flat" onClick={() => setRecipe(x => x.filter((_, j) => j !== i))} aria-label="Remove"><Trash2 /></IconButton>
              </div>
            )
          })}
        </div>
      </div>
    </Drawer>
  )
}

export default function MenuPage() {
  const q = useQuery({ queryKey: ['admin-menu'], queryFn: Admin.menu })
  const cats = useQuery({ queryKey: ['admin-cats'], queryFn: Admin.categories })
  const [edit, setEdit] = useState<Partial<AdminMenuItem> | null>(null)
  const catName = (i: AdminMenuItem) => cats.data?.find(c => c.id === i.category_id)?.name ?? ''
  return (
    <>
      <PageHeader title="Menu"><Button variant="primary" onClick={() => setEdit({})}><Plus />New dish</Button></PageHeader>
      <DataTable<AdminMenuItem> title="Dishes" rows={q.data} loading={q.isLoading} error={q.error} onRetry={() => void q.refetch()} rowKey={i => i.id} onRowClick={setEdit} empty="No dishes yet"
        search={i => `${i.name} ${catName(i)}`} checkboxes
        filters={[{ label: 'On menu', test: i => i.active && i.available_portions > 0 }, { label: 'Sold out', test: i => i.active && i.available_portions <= 0 }, { label: 'Hidden', test: i => !i.active }]}
        kebab={i => [{ label: 'Edit dish & recipe', onClick: () => setEdit(i) }]}
        columns={[
          { key: 'n', header: 'Dish', sort: i => i.name, render: i => <div className="cell-dish">{i.image_url ? <img className="photo-thumb" src={i.image_url} alt="" loading="lazy" /> : <DishPlaceholder />}<div><b>{i.name}</b><DishTags dietary={i.dietary} allergens={i.allergens} max={3} /></div></div> },
          { key: 'c', header: 'Category', sort: catName, render: i => catName(i) || <span className="faint">-</span> },
          { key: 'p', header: 'Price', num: true, sort: i => Number(i.price), render: i => money(i.price) },
          { key: 'co', header: 'Cost', num: true, sort: i => Number(i.cost ?? 0), render: i => i.cost != null ? money(i.cost) : <span className="faint">-</span> },
          { key: 'mg', header: 'Margin', num: true, sort: i => Number(i.margin ?? 0), render: i => i.margin != null ? money(i.margin) : <span className="faint">-</span> },
          { key: 'fc', header: 'Food cost', num: true, sort: i => Number(i.food_cost_pct ?? 0), render: i => i.food_cost_pct != null ? <Pill tone={foodCostTone(i.food_cost_pct)} plain>{i.food_cost_pct}%</Pill> : <span className="faint">-</span> },
          { key: 'a', header: 'Portions', num: true, sort: i => i.available_portions, render: i => i.available_portions ?? '-' },
          { key: 's', header: 'Status', render: i => !i.active ? <Pill>Hidden</Pill> : i.available_portions <= 0 ? <Pill tone="red">Sold out</Pill> : <Pill tone="green">On menu</Pill> },
        ]} />
      {edit && <Editor item={edit} onClose={() => setEdit(null)} />}
    </>
  )
}
