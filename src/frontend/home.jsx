import React, { useState } from 'react';
import ForgeReconciler, { Text, Stack, Button, TextArea, Textfield, Code } from '@forge/react';
import { invoke } from '@forge/bridge';

const App = () => {
  const [q, setQ] = useState('');
  const [v, setV] = useState('{}');
  const [out, setOut] = useState('');
  const run = async (name) => {
    setOut('running…');
    try {
      const payload = name === 'spikeGraph' ? { query: q, variables: JSON.parse(v || '{}') } : JSON.parse(q);
      setOut(JSON.stringify(await invoke(name, payload), null, 1));
    } catch (e) {
      setOut(`ERR ${e.message}`);
    }
  };
  return (
    <Stack space="space.100">
      <Text>Spike console</Text>
      <TextArea name="q" defaultValue="" onChange={(e) => setQ(e.target.value)} />
      <Textfield name="v" defaultValue="{}" onChange={(e) => setV(e.target.value)} />
      <Button onClick={() => run('spikeGraph')}>Graph</Button>
      <Button onClick={() => run('spikeRest')}>REST</Button>
      <Code>{out}</Code>
    </Stack>
  );
};

ForgeReconciler.render(<App />);
