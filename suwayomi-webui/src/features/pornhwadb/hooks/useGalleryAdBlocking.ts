/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import { useLocalStorage } from '@/base/hooks/useStorage.tsx';

/** Whether the Gallery tab leaves out ads, for this browser. */
export const useGalleryAdBlocking = () => useLocalStorage<boolean>('Duskreader::gallery-ad-blocking', true);
