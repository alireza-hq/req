import { Select } from '../../components/ui/Select'
import type { Destination, Tree } from './api'

export function destinations(tree: Tree) {
  return tree.collections.flatMap((collection) => {
    function nested(
      parentId: string | null,
      prefix: string,
    ): { id: string; name: string; destination: Destination }[] {
      return tree.folders
        .filter((folder) => folder.collectionId === collection.id && folder.parentId === parentId)
        .sort((left, right) => left.position - right.position)
        .flatMap((folder) => {
          const name = `${prefix} / ${folder.name}`
          return [
            {
              id: folder.id,
              name,
              destination: { collectionId: collection.id, folderId: folder.id },
            },
            ...nested(folder.id, name),
          ]
        })
    }
    return [
      {
        id: collection.id,
        name: collection.name,
        destination: { collectionId: collection.id, folderId: null },
      },
      ...nested(null, collection.name),
    ]
  })
}

export function DestinationSelect({
  options,
  id,
  onChange,
}: {
  options: ReturnType<typeof destinations>
  id: string
  onChange: (id: string) => void
}) {
  return (
    <label className="storage-field">
      Destination
      <Select value={id} onChange={(event) => onChange(event.target.value)}>
        {options.map(({ id, name }) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </Select>
    </label>
  )
}
