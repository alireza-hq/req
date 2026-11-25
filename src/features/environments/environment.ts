export type EnvironmentVariable = { name: string; value: string }

export type Environment = {
  id: string
  name: string
  variables: EnvironmentVariable[]
}

export const environments: Environment[] = [
  {
    id: 'development',
    name: 'Development',
    variables: [{ name: 'baseUrl', value: 'https://api.example.com' }],
  },
  {
    id: 'local',
    name: 'Local',
    variables: [{ name: 'baseUrl', value: 'http://localhost:3000' }],
  },
]
