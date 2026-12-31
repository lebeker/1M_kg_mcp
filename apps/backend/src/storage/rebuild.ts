import { localCaller } from '../config';
import { SearchIndex } from './dgraph/search';

void new SearchIndex().rebuild(localCaller.userId)
  .then(count => console.log('Reindexed %d accessible graphs', count));
